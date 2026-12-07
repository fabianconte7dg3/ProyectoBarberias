import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { BookingSidebarSummary } from './BookingSidebarSummary';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

const tenantVeterinaria: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  telefonoNegocio: null,
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinaria',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

const tenantBarberia: TenantPublica = {
  ...tenantVeterinaria,
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
};

describe('BookingSidebarSummary', () => {
  afterEach(() => cleanup());

  it('redacta textos neutros al género para terminologiaServicio y terminologiaEmpleado femeninos', () => {
    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <BookingSidebarSummary />
      </TenantProvider>,
    );

    expect(screen.queryByText('Elige tu consulta...')).not.toBeNull();
    expect(screen.queryByText('Elige tu veterinaria...')).not.toBeNull();
    expect(screen.queryByText(/un consulta/i)).toBeNull();
    expect(screen.queryByText(/un veterinaria/i)).toBeNull();
  });

  it('usa el ícono de la industria del tenant y no tijeras fijas en veterinaria', () => {
    const { container, rerender } = render(
      <TenantProvider tenant={tenantVeterinaria}>
        <BookingSidebarSummary servicioNombre="Vacunación" duracionMinutos={30} precio="25.00" />
      </TenantProvider>,
    );

    expect(container.querySelector('.lucide-paw-print')).not.toBeNull();
    expect(container.querySelector('.lucide-scissors')).toBeNull();

    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <BookingSidebarSummary servicioNombre="Corte clásico" duracionMinutos={30} precio="22.00" />
      </TenantProvider>,
    );

    expect(container.querySelector('.lucide-scissors')).not.toBeNull();
    expect(container.querySelector('.lucide-paw-print')).toBeNull();
  });

  it('muestra el botón de acción de escritorio con guía cuando está deshabilitado y ejecuta onAction al habilitarse', () => {
    const onAction = vi.fn();

    const { rerender } = render(
      <TenantProvider tenant={tenantVeterinaria}>
        <BookingSidebarSummary
          servicioNombre="Vacunación"
          precio="25.00"
          actionLabel="Continuar a fecha y hora"
          actionDisabled
          actionHint="Ahora elige tu veterinaria"
          onAction={onAction}
        />
      </TenantProvider>,
    );

    const btn = screen.getByRole('button', { name: 'Continuar a fecha y hora' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('Ahora elige tu veterinaria')).not.toBeNull();

    rerender(
      <TenantProvider tenant={tenantVeterinaria}>
        <BookingSidebarSummary
          servicioNombre="Vacunación"
          precio="25.00"
          empleadoNombre="Dra. Ana"
          actionLabel="Continuar a fecha y hora"
          actionDisabled={false}
          actionHint="Ahora elige tu veterinaria"
          onAction={onAction}
        />
      </TenantProvider>,
    );

    const enabledBtn = screen.getByRole('button', { name: 'Continuar a fecha y hora' });
    expect((enabledBtn as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Ahora elige tu veterinaria')).toBeNull();
    fireEvent.click(enabledBtn);
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
