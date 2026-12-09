import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import FechaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useBookingStore } from '@/lib/store';
import { fetchPublic } from '@/lib/api';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), back: vi.fn() }),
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

const openedStreams: string[] = [];

class MockEventSource {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  constructor(public url: string) {
    openedStreams.push(url);
  }
  close() {}
}

describe('FechaPage - filtro recibeReservas y store previo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    openedStreams.length = 0;
    vi.stubGlobal('EventSource', MockEventSource);
    useBookingStore.getState().reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('para "Cualquiera" solo consulta disponibilidad y stream de quienes tienen recibeReservas !== false', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: null,
      duracionMinutos: 30,
      itemNombre: 'Corte',
      itemPrecio: '12.00',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Apagado', rol: 'empleado', recibeReservas: false },
          { id: 'emp-on', nombreCompleto: 'Activo', rol: 'empleado', recibeReservas: true },
        ];
      }
      if (path.startsWith('/horarios/disponibilidad')) {
        return {
          disponible: true,
          jornada: { inicio: '09:00:00', fin: '18:00:00' },
          ocupados: [],
          almuerzo: null,
        };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchPublic).toHaveBeenCalledWith(
        expect.stringContaining('/horarios/disponibilidad?empleadoId=emp-on'),
      );
    });

    expect(mockedFetchPublic).not.toHaveBeenCalledWith(
      expect.stringContaining('empleadoId=emp-off'),
    );
    await waitFor(() => {
      expect(openedStreams.some((u) => u.includes('empleadoId=emp-on'))).toBe(true);
    });
    expect(openedStreams.some((u) => u.includes('empleadoId=emp-off'))).toBe(false);
  });

  it('si el store tenía seleccionado un profesional con recibeReservas=false, lo limpia y muestra aviso claro', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: 'emp-off',
      empleadoNombre: 'Carlos Apagado',
      duracionMinutos: 30,
      itemNombre: 'Corte',
      itemPrecio: '12.00',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Carlos Apagado', rol: 'empleado', recibeReservas: false },
          { id: 'emp-on', nombreCompleto: 'Activo', rol: 'empleado', recibeReservas: true },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );

    expect(
      await screen.findByText(/Carlos Apagado no recibe reservas en línea/i),
    ).toBeTruthy();
    expect(useBookingStore.getState().empleadoId).toBeUndefined();
    expect(openedStreams).toHaveLength(0);
  });

  it('si no queda ningún profesional habilitado, muestra mensaje claro en vez de pantalla vacía', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: null,
      duracionMinutos: 30,
      itemNombre: 'Corte',
      itemPrecio: '12.00',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Carlos Apagado', rol: 'empleado', recibeReservas: false },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );

    expect(await screen.findByText(/Sin barberos disponibles en línea/i)).toBeTruthy();
  });

  it('cuando tenía un profesional seleccionado y nadie recibe reservas, limpia selección sin hacer una segunda carga ni parpadear', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: 'emp-off',
      empleadoNombre: 'Carlos Apagado',
      duracionMinutos: 30,
      itemNombre: 'Corte',
      itemPrecio: '12.00',
      fecha: '2099-06-15',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-off', nombreCompleto: 'Carlos Apagado', rol: 'empleado', recibeReservas: false },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );

    expect(await screen.findByText(/Sin barberos disponibles en línea/i)).toBeTruthy();
    expect(useBookingStore.getState().empleadoId).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText(/Sin barberos disponibles en línea/i)).toBeTruthy();
    expect(mockedFetchPublic).toHaveBeenCalledTimes(2);
    expect(openedStreams).toHaveLength(0);
  });

  it('recarga disponibilidad al cambiar de fecha cuando hay profesionales habilitados', async () => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      empleadoId: 'emp-on',
      empleadoNombre: 'Activo',
      duracionMinutos: 30,
      itemNombre: 'Corte',
      itemPrecio: '12.00',
    });

    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'emp-on', nombreCompleto: 'Activo', rol: 'empleado', recibeReservas: true },
        ];
      }
      if (path.startsWith('/horarios/disponibilidad')) {
        return {
          disponible: true,
          jornada: { inicio: '09:00:00', fin: '18:00:00' },
          ocupados: [],
          almuerzo: null,
        };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchPublic).toHaveBeenCalledWith(
        expect.stringContaining('/horarios/disponibilidad?empleadoId=emp-on'),
      );
    });

    const dayButtons = screen
      .getAllByRole('button')
      .filter((btn) => btn.hasAttribute('aria-pressed'));
    expect(dayButtons.length).toBeGreaterThan(1);

    const callsBefore = mockedFetchPublic.mock.calls.filter((c) =>
      String(c[0]).startsWith('/horarios/disponibilidad'),
    ).length;

    fireEvent.click(dayButtons[1]);

    await waitFor(() => {
      const callsAfter = mockedFetchPublic.mock.calls.filter((c) =>
        String(c[0]).startsWith('/horarios/disponibilidad'),
      ).length;
      expect(callsAfter).toBeGreaterThan(callsBefore);
    });
  });
});

describe('FechaPage - por qué un día no tiene horarios', () => {
  const jornada = { inicio: '09:00:00', fin: '18:00:00' };
  const abierto = { disponible: true, jornada, ocupados: [], almuerzo: null };
  const cerrado = { disponible: false, jornada: null, ocupados: [], almuerzo: null };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    // 8:00 p. m. en Panamá: la jornada de hoy ya terminó.
    vi.setSystemTime(new Date('2026-12-08T20:00:00-05:00'));
    vi.stubGlobal('EventSource', MockEventSource);
    useBookingStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    cleanup();
  });

  function abrir(fecha: string, disponibilidad: object | Error) {
    useBookingStore.setState({ servicioId: 'srv-1', empleadoId: null, duracionMinutos: 30, fecha });
    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) return [{ id: 'emp-1', rol: 'empleado' }];
      if (disponibilidad instanceof Error) throw disponibilidad;
      return disponibilidad;
    });
    render(
      <TenantProvider tenant={tenantDemo}>
        <FechaPage />
      </TenantProvider>,
    );
  }

  it('hoy con la jornada ya pasada', async () => {
    abrir('2026-12-08', abierto);
    expect(await screen.findByText('Hoy ya no quedan horarios, elige otro día.')).toBeTruthy();
  });

  it('un día en que no se atiende', async () => {
    abrir('2026-12-10', cerrado);
    expect(await screen.findByText(/Este día no se atiende/)).toBeTruthy();
  });

  it('un día lleno', async () => {
    abrir('2026-12-10', {
      ...abierto,
      ocupados: [
        { tipo: 'bloqueo', id: 'b1', inicio: '2026-12-10T09:00:00-05:00', fin: '2026-12-10T18:00:00-05:00' },
      ],
    });
    expect(await screen.findByText(/ya no queda espacio para tu servicio/)).toBeTruthy();
  });

  it('si falla la consulta no inventa la causa', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    abrir('2026-12-10', new Error('red'));
    expect(await screen.findByText(/No pudimos cargar los horarios/)).toBeTruthy();
  });
});
