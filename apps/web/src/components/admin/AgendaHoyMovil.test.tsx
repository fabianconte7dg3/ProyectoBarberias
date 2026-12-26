import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { AgendaHoyMovil } from './AgendaHoyMovil';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import type { CitaAgenda } from './CitaCard';

vi.mock('@/components/pacientes/PacienteAvatar', () => ({
  PacienteAvatarAuth: ({ nombre }: { nombre?: string }) => (
    <div data-testid="paciente-avatar" aria-label={nombre || 'Mascota'} />
  ),
}));

const tenantVet: TenantPublica = {
  nombreComercial: 'Veterinaria Piloto',
  slug: 'vet-demo',
  telefonoNegocio: null,
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

const tenantBarberia: TenantPublica = {
  ...tenantVet,
  nombreComercial: 'Barbería Piloto',
  slug: 'barberia-demo',
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
};

const now = Date.now();
const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

const citasDemo: CitaAgenda[] = [
  {
    id: 'c-en-curso',
    inicioEstimado: iso(-10),
    finEstimado: iso(20),
    estado: 'en_curso',
    origen: 'manual',
    empleadoId: 'emp-1',
    empleadoNombre: 'Dra. Gómez',
    clienteId: 'cli-1',
    clienteNombre: 'Ana Pérez',
    clienteTelefono: '60000001',
    servicioId: 'srv-1',
    servicioNombre: 'Consulta general',
    servicioPrecio: 25,
    servicioDuracion: 30,
    pacienteId: 'pac-1',
    pacienteNombre: 'Firulais',
  },
  {
    id: 'c-sig-1',
    inicioEstimado: iso(30),
    finEstimado: iso(60),
    estado: 'programada',
    origen: 'web_cliente',
    empleadoId: 'emp-1',
    empleadoNombre: 'Dra. Gómez',
    clienteId: 'cli-2',
    clienteNombre: 'Carlos Vega',
    clienteTelefono: '60000002',
    servicioId: 'srv-2',
    servicioNombre: 'Vacuna antirrábica',
    servicioPrecio: 18,
    servicioDuracion: 30,
    pacienteId: 'pac-2',
    pacienteNombre: 'Luna',
    confirmada: true,
  },
  {
    id: 'c-sig-2',
    inicioEstimado: iso(75),
    finEstimado: iso(105),
    estado: 'programada',
    origen: 'web_cliente',
    empleadoId: 'emp-1',
    empleadoNombre: 'Dra. Gómez',
    clienteId: 'cli-3',
    clienteNombre: 'Rita Solís',
    clienteTelefono: '60000003',
    servicioId: 'srv-3',
    servicioNombre: 'Control',
    servicioPrecio: 15,
    servicioDuracion: 30,
    pacienteId: 'pac-3',
    pacienteNombre: 'Nala',
    confirmada: false,
  },
  {
    id: 'c-done',
    inicioEstimado: iso(-90),
    finEstimado: iso(-60),
    estado: 'completada',
    origen: 'manual',
    empleadoId: 'emp-1',
    empleadoNombre: 'Dra. Gómez',
    clienteId: 'cli-4',
    clienteNombre: 'Luis Mora',
    clienteTelefono: '60000004',
    servicioId: 'srv-1',
    servicioNombre: 'Consulta general',
    servicioPrecio: 12,
    servicioDuracion: 30,
    pacienteId: 'pac-4',
    pacienteNombre: 'Toby',
  },
];

describe('AgendaHoyMovil', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra aviso de citas sin confirmar, atención en curso, siguientes con opciones y atendidos plegado (sin botón confirmar)', () => {
    const onCobrarClick = vi.fn();
    const onOpenWalkIn = vi.fn();

    const { container } = render(
      <TenantProvider tenant={tenantVet}>
        <AgendaHoyMovil
          citas={citasDemo}
          currentUserId="emp-1"
          currentUserRole="empleado"
          onStatusChange={vi.fn()}
          onCobrarClick={onCobrarClick}
          onOpenWalkIn={onOpenWalkIn}
        />
      </TenantProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeTruthy();
    expect(screen.getByText('1 cita sin confirmar')).toBeTruthy();
    expect(screen.getByText('Ahora · en atención')).toBeTruthy();
    expect(screen.getByText('Firulais')).toBeTruthy();
    expect(screen.getByText('Confirmada')).toBeTruthy();
    expect(screen.getByText('Sin confirmar')).toBeTruthy();

    // No existe botón de confirmar cita (el personal no tiene endpoint aún)
    expect(screen.queryByRole('button', { name: /^Confirmar$/i })).toBeNull();

    // Atendidos hoy está plegado por defecto
    const detailsList = Array.from(container.querySelectorAll('details'));
    const atendidosDetails = detailsList.find((d) =>
      d.textContent?.includes('Atendidos hoy (1)'),
    );
    expect(atendidosDetails).toBeTruthy();
    expect(atendidosDetails?.open).toBe(false);

    // Botón fijo abajo para cobrar la atención en curso
    const cobrarFijo = screen.getByRole('button', { name: 'Cobrar $25.00' });
    fireEvent.click(cobrarFijo);
    expect(onCobrarClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'c-en-curso' }),
    );

    // Sin reserva abre walk-in
    fireEvent.click(screen.getByRole('button', { name: 'Sin reserva' }));
    expect(onOpenWalkIn).toHaveBeenCalledTimes(1);
  });

  it('usa terminología de barbería ("Ahora · en la silla" y "Pasar a silla") cuando corresponde', () => {
    render(
      <TenantProvider tenant={tenantBarberia}>
        <AgendaHoyMovil
          citas={[
            {
              ...citasDemo[0],
              pacienteId: null,
              pacienteNombre: null,
              clienteNombre: 'Marco Ríos',
              servicioNombre: 'Corte y barba',
              servicioPrecio: 15,
            },
            {
              ...citasDemo[1],
              pacienteId: null,
              pacienteNombre: null,
              clienteNombre: 'Carlos Vega',
              servicioNombre: 'Corte clásico',
              servicioPrecio: 10,
            },
          ]}
          currentUserId="emp-1"
          currentUserRole="empleado"
          onStatusChange={vi.fn()}
          onCobrarClick={vi.fn()}
          onOpenWalkIn={vi.fn()}
        />
      </TenantProvider>,
    );

    expect(screen.getByText('Ahora · en la silla')).toBeTruthy();
    expect(screen.getByText('Marco Ríos')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pasar a silla' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ficha del cliente' })).toBeTruthy();
  });

  it('cancelar en móvil SIEMPRE pide confirmación con ConfirmDialog antes de llamar a onStatusChange', async () => {
    const onStatusChange = vi.fn().mockResolvedValue(undefined);

    render(
      <TenantProvider tenant={tenantVet}>
        <AgendaHoyMovil
          citas={[citasDemo[1]]}
          currentUserId="emp-1"
          currentUserRole="empleado"
          onStatusChange={onStatusChange}
          onCobrarClick={vi.fn()}
          onOpenWalkIn={vi.fn()}
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cita' }));

    // No debe cancelar en un toque
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText('¿Cancelar esta cita?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cita' }));

    await waitFor(() => {
      expect(onStatusChange).toHaveBeenCalledWith('c-sig-1', 'cancelada');
    });
  });

  it('no llegó en móvil pide confirmación antes de registrar el strike', async () => {
    const onStatusChange = vi.fn().mockResolvedValue(undefined);

    render(
      <TenantProvider tenant={tenantVet}>
        <AgendaHoyMovil
          citas={[citasDemo[1]]}
          currentUserId="emp-1"
          currentUserRole="empleado"
          onStatusChange={onStatusChange}
          onCobrarClick={vi.fn()}
          onOpenWalkIn={vi.fn()}
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'No llegó' }));

    // No debe registrar la inasistencia en un toque
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText('¿Marcar como no llegó?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar no llegó' }));

    await waitFor(() => {
      expect(onStatusChange).toHaveBeenCalledWith('c-sig-1', 'ausente_strike');
    });
  });

  it('permite cobrar sin iniciar desde Opciones y bloquea iniciar atención si ya hay una en curso', () => {
    const onCobrarClick = vi.fn();

    render(
      <TenantProvider tenant={tenantVet}>
        <AgendaHoyMovil
          citas={[citasDemo[0], citasDemo[1]]}
          currentUserId="emp-1"
          currentUserRole="empleado"
          onStatusChange={vi.fn()}
          onCobrarClick={onCobrarClick}
          onOpenWalkIn={vi.fn()}
        />
      </TenantProvider>,
    );

    const btnIniciar = screen.getByRole('button', {
      name: 'Iniciar atención',
    }) as HTMLButtonElement;
    expect(btnIniciar.disabled).toBe(true);
    expect(
      screen.getByText(/Cobra o finaliza la atención en curso antes de pasar a otro turno/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cobrar sin iniciar' }));
    expect(onCobrarClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-sig-1' }));
  });
});
