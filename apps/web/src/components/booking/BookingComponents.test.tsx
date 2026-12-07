import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { ServiceSelection } from './ServiceSelection';
import { BarberSelection } from './BarberSelection';
import { BarberProfileCard } from './BarberProfileCard';
import { BookingSummary } from './BookingSummary';
import { IndustryIcon } from '@/components/shared/IndustryIcon';

function makeTenant(overrides: Partial<TenantPublica> = {}): TenantPublica {
  return {
    nombreComercial: 'Clínica Norte',
    slug: 'clinica-norte',
    telefonoNegocio: null,
    colorPrimario: null,
    logoUrl: null,
    industria: 'clinica_medica',
    terminologiaEmpleado: 'Doctor',
    terminologiaServicio: 'Consulta',
    terminologiaCliente: 'Paciente',
    configCamposPersonalizados: [],
    configWidgetsDestacados: [],
    killSwitchActivo: false,
    ...overrides,
  };
}

describe('Booking components (industria dinámica y guía de pasos)', () => {
  afterEach(() => cleanup());

  it('IndustryIcon selecciona ícono acorde a cada industria y evita tijeras fuera de barbería', () => {
    const { container, rerender } = render(
      <TenantProvider tenant={makeTenant({ industria: 'clinica_medica' })}>
        <IndustryIcon />
      </TenantProvider>,
    );
    expect(container.querySelector('.lucide-stethoscope')).not.toBeNull();
    expect(container.querySelector('.lucide-scissors')).toBeNull();

    rerender(
      <TenantProvider tenant={makeTenant({ industria: 'taller_mecanico' })}>
        <IndustryIcon />
      </TenantProvider>,
    );
    expect(container.querySelector('.lucide-wrench')).not.toBeNull();

    rerender(
      <TenantProvider tenant={makeTenant({ industria: 'barberia' })}>
        <IndustryIcon />
      </TenantProvider>,
    );
    expect(container.querySelector('.lucide-scissors')).not.toBeNull();
  });

  it('ServiceSelection usa terminología dinámica y permite seleccionar servicios y combos', () => {
    const onSelectServicio = vi.fn();
    const onSelectCombo = vi.fn();

    render(
      <TenantProvider tenant={makeTenant()}>
        <ServiceSelection
          servicios={[
            { id: 's1', nombre: 'Chequeo general', duracionMinutos: 30, precioBase: '35.00' },
          ]}
          combos={[
            {
              id: 'c1',
              nombre: 'Pack preventivo',
              precioTotal: '60.00',
              duracionAjustadaMinutos: 50,
              servicios: [
                {
                  servicioId: 's1',
                  servicio: { id: 's1', nombre: 'Chequeo', duracionMinutos: 30, precioBase: '35.00' },
                },
              ],
            },
          ]}
          selectedServicioId="s1"
          onSelectServicio={onSelectServicio}
          onSelectCombo={onSelectCombo}
        />
      </TenantProvider>,
    );

    expect(screen.queryByText('Elige tu consulta')).not.toBeNull();
    expect(screen.queryByText('2 disponibles')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Chequeo general/i }));
    expect(onSelectServicio).toHaveBeenCalledWith('s1');

    fireEvent.click(screen.getByRole('button', { name: /Pack preventivo/i }));
    expect(onSelectCombo).toHaveBeenCalledWith('c1');
  });

  it('BarberSelection muestra guía cuando falta elegir y permite elegir Cualquiera o un profesional', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <TenantProvider tenant={makeTenant()}>
        <BarberSelection
          empleados={[{ id: 'e1', nombre: 'Dr. Carlos Ruiz', fotoUrl: null }]}
          onSelect={onSelect}
          lockedHint="Elige primero tu consulta"
        />
      </TenantProvider>,
    );

    expect(screen.queryByText('Elige a tu doctor')).not.toBeNull();
    expect(screen.queryByText('Elige primero tu consulta')).not.toBeNull();

    rerender(
      <TenantProvider tenant={makeTenant()}>
        <BarberSelection
          empleados={[{ id: 'e1', nombre: 'Dr. Carlos Ruiz', fotoUrl: null }]}
          onSelect={onSelect}
          requiresSelection
        />
      </TenantProvider>,
    );

    expect(screen.queryByText('Elige una opción')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Cualquiera/i }));
    expect(onSelect).toHaveBeenCalledWith(null);

    fireEvent.click(screen.getByRole('button', { name: /Dr. Carlos Ruiz/i }));
    expect(onSelect).toHaveBeenCalledWith('e1');
  });

  it('BarberProfileCard y BookingSummary usan terminología e ícono de la industria', () => {
    const { container } = render(
      <TenantProvider tenant={makeTenant({ industria: 'veterinaria', terminologiaEmpleado: 'Veterinario', terminologiaServicio: 'Consulta' })}>
        <BarberProfileCard empleado={{ id: 'e1', nombre: 'Dr. Méndez', fotoUrl: null }} />
        <BookingSummary
          servicioNombre="Vacuna anual"
          empleadoNombre="Dr. Méndez"
          fecha="2026-12-08"
          hora="14:00"
          precio="25.00"
        />
      </TenantProvider>,
    );

    expect(screen.queryByText('Tu veterinario de atención')).not.toBeNull();
    expect(screen.queryByText('Vacuna anual')).not.toBeNull();
    expect(container.querySelectorAll('.lucide-paw-print').length).toBe(2);
    expect(container.querySelector('.lucide-scissors')).toBeNull();
  });
});
