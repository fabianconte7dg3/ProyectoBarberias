import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { CitaCard, type CitaAgenda } from './CitaCard';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

const baseTenant: TenantPublica = {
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
};

function makeCita(estado: CitaAgenda['estado']): CitaAgenda {
  const base = new Date('2026-12-07T10:00:00.000Z');
  const fin = new Date('2026-12-07T10:30:00.000Z');
  return {
    id: `cita-${estado}`,
    inicioEstimado: base.toISOString(),
    finEstimado: fin.toISOString(),
    estado,
    origen: 'manual',
    empleadoId: 'emp-1',
    empleadoNombre: 'Dr. Méndez',
    clienteId: 'cli-1',
    clienteNombre: 'Ana López',
    clienteTelefono: '60000001',
    servicioId: 'srv-1',
    servicioNombre: 'Consulta general',
    servicioPrecio: 35,
    servicioDuracion: 30,
  };
}

describe('CitaCard (terminología por industria)', () => {
  afterEach(() => cleanup());

  it('usa "En atención" e "Iniciar atención" en negocios que no son barbería', () => {
    const onStatusChange = vi.fn();

    const { rerender } = render(
      <TenantProvider tenant={baseTenant}>
        <CitaCard
          cita={makeCita('en_curso')}
          onStatusChange={onStatusChange}
          canEdit
        />
      </TenantProvider>,
    );

    expect(screen.getByText('En atención')).toBeTruthy();
    expect(screen.queryByText(/En silla/i)).toBeNull();

    rerender(
      <TenantProvider tenant={baseTenant}>
        <CitaCard
          cita={makeCita('programada')}
          onStatusChange={onStatusChange}
          canEdit
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    const iniciarBtn = screen.getByRole('menuitem', { name: 'Iniciar atención' });
    expect(iniciarBtn).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Pasar a silla/i })).toBeNull();

    fireEvent.click(iniciarBtn);
    expect(onStatusChange).toHaveBeenCalledWith('cita-programada', 'en_curso');
  });

  it('mantiene "En silla" y "Pasar a silla" en barbería', () => {
    const tenantBarberia: TenantPublica = {
      ...baseTenant,
      nombreComercial: 'Barbería Central',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };

    const { rerender } = render(
      <TenantProvider tenant={tenantBarberia}>
        <CitaCard
          cita={makeCita('en_curso')}
          onStatusChange={vi.fn()}
          canEdit
        />
      </TenantProvider>,
    );

    expect(screen.getByText('En silla')).toBeTruthy();

    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <CitaCard
          cita={makeCita('programada')}
          onStatusChange={vi.fn()}
          canEdit
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    expect(screen.getByRole('menuitem', { name: 'Pasar a silla' })).toBeTruthy();
  });

  it('marcar ausente desde el menú pide confirmación antes de llamar a onStatusChange', async () => {
    const onStatusChange = vi.fn().mockResolvedValue(undefined);
    render(
      <TenantProvider tenant={baseTenant}>
        <CitaCard
          cita={makeCita('programada')}
          onStatusChange={onStatusChange}
          onCobrarClick={vi.fn()}
          canEdit
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Marcar ausente/ }));

    // No debe registrar el strike en un toque
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(screen.getByText('¿Marcar como no llegó?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar no llegó' }));

    await waitFor(() => {
      expect(onStatusChange).toHaveBeenCalledWith('cita-programada', 'ausente_strike');
    });
  });

  it('oculta las acciones de cambio de estado y cancelación cuando la cita ya está completada', () => {
    render(
      <TenantProvider tenant={baseTenant}>
        <CitaCard
          cita={makeCita('completada')}
          onStatusChange={vi.fn()}
          onCobrarClick={vi.fn()}
          canEdit
        />
      </TenantProvider>,
    );

    expect(screen.getByText('Completada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Opciones de cita' })).toBeNull();
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('muestra el nombre del paciente/mascota en vista parrilla y en vista lista', () => {
    const citaConMascota: CitaAgenda = {
      ...makeCita('programada'),
      pacienteId: 'pac-1',
      pacienteNombre: 'Firulais',
    };

    const { rerender } = render(
      <TenantProvider tenant={{ ...baseTenant, industria: 'veterinaria' }}>
        <CitaCard
          cita={citaConMascota}
          onStatusChange={vi.fn()}
          canEdit
          showEmpleado={false}
        />
      </TenantProvider>,
    );

    expect(screen.getByText(/Firulais/)).toBeTruthy();

    rerender(
      <TenantProvider tenant={{ ...baseTenant, industria: 'veterinaria' }}>
        <CitaCard
          cita={citaConMascota}
          onStatusChange={vi.fn()}
          canEdit
          showEmpleado
        />
      </TenantProvider>,
    );

    expect(screen.getByText(/Firulais/)).toBeTruthy();
  });

  it('muestra acceso directo a la ficha de la mascota en veterinaria cuando hay pacienteId y no en otras industrias', () => {
    const citaConMascota: CitaAgenda = {
      ...makeCita('completada'),
      pacienteId: 'pac-99',
      pacienteNombre: 'Firulais',
    };

    const { rerender } = render(
      <TenantProvider tenant={{ ...baseTenant, slug: 'vet-norte', industria: 'veterinaria' }}>
        <CitaCard cita={citaConMascota} onStatusChange={vi.fn()} canEdit />
      </TenantProvider>,
    );

    const fichaLink = screen.getByRole('link', { name: 'Ver ficha de Firulais' });
    expect(fichaLink.getAttribute('href')).toBe('/vet-norte/admin/pacientes/pac-99');

    rerender(
      <TenantProvider tenant={{ ...baseTenant, slug: 'clinica-norte', industria: 'clinica_medica' }}>
        <CitaCard cita={citaConMascota} onStatusChange={vi.fn()} canEdit />
      </TenantProvider>,
    );

    expect(screen.queryByRole('link', { name: 'Ver ficha de Firulais' })).toBeNull();
  });

  it('pide confirmación con ConfirmDialog antes de cancelar una cita desde la agenda', () => {
    const onStatusChange = vi.fn();

    render(
      <TenantProvider tenant={baseTenant}>
        <CitaCard cita={makeCita('programada')} onStatusChange={onStatusChange} canEdit />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelar cita' }));

    expect(onStatusChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText('¿Cancelar esta cita?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(onStatusChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelar cita' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cita' }));

    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenCalledWith('cita-programada', 'cancelada');
  });

  it('evita el doble envío si se confirma cancelar repetidamente mientras la acción está en curso', async () => {
    let resolver!: () => void;
    const onStatusChange = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolver = resolve;
        }),
    );

    render(
      <TenantProvider tenant={baseTenant}>
        <CitaCard cita={makeCita('programada')} onStatusChange={onStatusChange} canEdit />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de cita' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelar cita' }));

    const btnConfirmar = screen.getByRole('button', { name: 'Cancelar cita' }) as HTMLButtonElement;
    fireEvent.click(btnConfirmar);
    fireEvent.click(btnConfirmar);

    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(btnConfirmar.disabled).toBe(true);

    resolver();
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });
});

describe('CitaCard (registrar consulta)', () => {
  afterEach(() => cleanup());

  it('ofrece la consulta, también en citas completadas, solo si se pasa el manejador', () => {
    const onConsultaClick = vi.fn();
    const cita = { ...makeCita('completada'), pacienteId: 'pac-1', pacienteNombre: 'Luna' };
    const tarjeta = (extra: { onConsultaClick?: (c: CitaAgenda) => void }) => (
      <TenantProvider tenant={{ ...baseTenant, industria: 'veterinaria' }}>
        <CitaCard cita={cita} onStatusChange={vi.fn()} canEdit {...extra} />
      </TenantProvider>
    );

    const { rerender } = render(tarjeta({ onConsultaClick }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar consulta de Luna' }));
    expect(onConsultaClick).toHaveBeenCalledWith(cita);

    rerender(tarjeta({}));
    expect(screen.queryByRole('button', { name: /Registrar consulta/ })).toBeNull();
  });
});
