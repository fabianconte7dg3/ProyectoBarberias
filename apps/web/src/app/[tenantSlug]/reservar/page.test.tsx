import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import ReservarPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useBookingStore } from '@/lib/store';
import { fetchPublic } from '@/lib/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchPublic: vi.fn(),
  };
});

const mockedFetchPublic = vi.mocked(fetchPublic);

const tenantDemo: TenantPublica = {
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
  telefonoNegocio: '61234567',
  colorPrimario: null,
  logoUrl: null,
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

const serviciosFixture = [
  { id: 'srv-1', nombre: 'Corte', duracionMinutos: 30, precioBase: '12.00', activo: true },
];

describe('ReservarPage - filtro recibeReservas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBookingStore.getState().reset();
  });

  afterEach(() => cleanup());

  it('excluye a quienes tienen recibeReservas=false y limpia selección previa guardada en el store', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: 'emp-off',
      empleadoNombre: 'Barbero Apagado',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/servicios/publico/')) return serviciosFixture;
      if (path.startsWith('/combos/publico/')) return [];
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Barbero Apagado', rol: 'empleado', recibeReservas: false },
          { id: 'emp-on-1', nombreCompleto: 'Barbero Uno', rol: 'empleado', recibeReservas: true },
          { id: 'emp-on-2', nombreCompleto: 'Admin Dos', rol: 'admin', recibeReservas: true },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <ReservarPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Barbero Uno')).toBeTruthy();
    expect(screen.getByText('Admin Dos')).toBeTruthy();
    expect(screen.queryByText('Barbero Apagado')).toBeNull();

    await waitFor(() => {
      expect(useBookingStore.getState().empleadoId).toBeUndefined();
    });
  });

  it('muestra un mensaje claro cuando nadie recibe reservas en línea', async () => {
    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/servicios/publico/')) return serviciosFixture;
      if (path.startsWith('/combos/publico/')) return [];
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Barbero Apagado', rol: 'empleado', recibeReservas: false },
          { id: 'rec-1', nombreCompleto: 'Recepción', rol: 'recepcion', recibeReservas: true },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <ReservarPage />
      </TenantProvider>,
    );

    expect(await screen.findByText(/Sin barberos disponibles en línea/i)).toBeTruthy();
  });

  it('si falla la carga del catálogo muestra aviso de error con botón Reintentar, sin mostrar "Sin disponibles" ni borrar la selección guardada', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: 'emp-on-1',
      empleadoNombre: 'Barbero Uno',
      fecha: '2026-12-20',
      hora: '10:00',
    });

    let shouldFail = true;
    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (shouldFail) {
        throw new Error('Fallo de red');
      }
      if (path.startsWith('/servicios/publico/')) return serviciosFixture;
      if (path.startsWith('/combos/publico/')) return [];
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-on-1', nombreCompleto: 'Barbero Uno', rol: 'empleado', recibeReservas: true },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <ReservarPage />
      </TenantProvider>,
    );

    expect(await screen.findByText(/No se pudo cargar el catálogo/i)).toBeTruthy();
    expect(screen.queryByText(/Sin barberos disponibles en línea/i)).toBeNull();
    expect(useBookingStore.getState().empleadoId).toBe('emp-on-1');
    expect(useBookingStore.getState().servicioId).toBe('srv-1');
    expect(useBookingStore.getState().fecha).toBe('2026-12-20');
    expect(useBookingStore.getState().hora).toBe('10:00');

    shouldFail = false;
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/i }));

    expect((await screen.findAllByText('Barbero Uno')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/No se pudo cargar el catálogo/i)).toBeNull();
  });
});
