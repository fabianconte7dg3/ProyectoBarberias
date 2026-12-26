import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import MiSillaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { fetchApi } from '@/lib/api';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'veterinaria-piloto' }),
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchApi: vi.fn(),
  };
});

const mockedFetchApi = vi.mocked(fetchApi);

const tenantVet: TenantPublica = {
  nombreComercial: 'Veterinaria Piloto',
  slug: 'veterinaria-piloto',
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

describe('MiSillaPage (sin layout)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    vi.stubGlobal('localStorage', mockStorage);
    Object.defineProperty(window, 'localStorage', { value: mockStorage, configurable: true });
    useAdminStore.persist.setOptions({ storage: createJSONStorage(() => mockStorage) });
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('no dispara peticiones de citas ni desempeño si /auth/me es de otro negocio', async () => {
    useAdminStore.getState().login(
      { id: 'qa-u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockResolvedValueOnce({
      userId: 'qa-u1',
      tenantId: 't-qa',
      tenantSlug: 'qa-test',
      rol: 'empleado',
      nombreCompleto: 'Barbero QA',
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/veterinaria-piloto/admin/login');
    });

    expect(mockedFetchApi).toHaveBeenCalledTimes(1);
    expect(mockedFetchApi).toHaveBeenCalledWith('/auth/me');
    expect(screen.queryByText(/Mi Silla|Mi turno/i)).toBeNull();
  });

  it('muestra primero al cliente en atención con Cobrar, luego siguientes turnos, cifras abajo y tabla responsiva (sin tijeras ni silla en veterinaria)', async () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const now = Date.now();
    const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'v-emp',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path.startsWith('/citas')) {
        return [
          {
            id: 'c-1',
            inicioEstimado: iso(-10),
            finEstimado: iso(20),
            estado: 'en_curso',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-1',
            clienteNombre: 'Carlos Mendoza',
            clienteTelefono: '60000001',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 35,
            servicioDuracion: 30,
          },
          {
            id: 'c-2',
            inicioEstimado: iso(30),
            finEstimado: iso(60),
            estado: 'programada',
            origen: 'web_cliente',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-2',
            clienteNombre: 'Andrés Paredes',
            clienteTelefono: '60000002',
            servicioId: 's-2',
            servicioNombre: 'Vacunación',
            servicioPrecio: 22,
            servicioDuracion: 30,
          },
          {
            id: 'c-3',
            inicioEstimado: iso(-90),
            finEstimado: iso(-60),
            estado: 'completada',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-3',
            clienteNombre: 'Laura Gómez',
            clienteTelefono: '60000003',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 30,
            servicioDuracion: 30,
          },
        ];
      }
      if (path.startsWith('/reportes/mi-desempeno')) {
        return { totalCitas: 1, comisionTotal: 15, propinaTotal: 5 };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const { container } = render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Carlos Mendoza')).not.toBeNull();
    });

    const cobrarBtn = screen.getByRole('button', { name: /Cobrar \$35\.00/i });
    const siguientesHeading = screen.getByText('Siguientes turnos');
    const resumenHeading = screen.getByText('Resumen del día');

    expect(screen.getByRole('heading', { name: 'Mi turno' })).toBeTruthy();
    expect(screen.getByText('En atención')).toBeTruthy();
    expect(screen.queryByText(/silla/i)).toBeNull();
    expect(container.querySelector('.lucide-scissors')).toBeNull();
    expect(container.querySelector('.lucide-paw-print')).not.toBeNull();

    // Orden en DOM: cliente en silla + Cobrar -> siguientes turnos -> resumen del día
    expect(
      Boolean(cobrarBtn.compareDocumentPosition(siguientesHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(siguientesHeading.compareDocumentPosition(resumenHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Tabla de completados en modo mobileCards (block md:table)
    const table = container.querySelector('table[data-slot="table"]');
    expect(table?.className).toContain('block');
    expect(table?.className).toContain('md:table');
    expect(screen.queryByText('Laura Gómez')).not.toBeNull();
  });

  it('muestra arriba el estado vacío "Sin atención en curso" y las cifras del día al final en veterinaria, y conserva "silla" en barbería', async () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const now = Date.now();
    const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'v-emp',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path.startsWith('/citas')) {
        return [
          {
            id: 'c-done',
            inicioEstimado: iso(-90),
            finEstimado: iso(-60),
            estado: 'completada',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-3',
            clienteNombre: 'Laura Gómez',
            clienteTelefono: '60000003',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 30,
            servicioDuracion: 30,
          },
        ];
      }
      if (path.startsWith('/reportes/mi-desempeno')) {
        return { totalCitas: 1, comisionTotal: 15, propinaTotal: 5 };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const { container, rerender } = render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    const emptyHeading = await screen.findByText('Sin atención en curso');
    const resumenHeading = screen.getByText('Resumen del día');
    expect(screen.queryByText('Nadie en la silla')).toBeNull();
    expect(container.querySelector('.lucide-armchair')).toBeNull();

    expect(
      Boolean(emptyHeading.compareDocumentPosition(resumenHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    const tenantBarberia: TenantPublica = {
      ...tenantVet,
      nombreComercial: 'Barbería Piloto',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };
    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <MiSillaPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Nadie en la silla')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mi silla' })).toBeTruthy();
    expect(container.querySelector('.lucide-armchair')).not.toBeNull();
    expect(container.querySelector('.lucide-scissors')).not.toBeNull();
  });

  it('permite pasar a atención a cualquier cliente en espera (no solo al primero) cuando no hay nadie en atención', async () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const now = Date.now();
    const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'v-emp',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path.startsWith('/citas/c-2/estado')) {
        return { id: 'c-2', estado: 'en_curso' };
      }
      if (path.startsWith('/citas')) {
        return [
          {
            id: 'c-1',
            inicioEstimado: iso(15),
            finEstimado: iso(45),
            estado: 'programada',
            origen: 'web_cliente',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-1',
            clienteNombre: 'Primero En Cola',
            clienteTelefono: '60000001',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 25,
            servicioDuracion: 30,
            pacienteId: 'pac-1',
            pacienteNombre: 'Luna',
          },
          {
            id: 'c-2',
            inicioEstimado: iso(60),
            finEstimado: iso(90),
            estado: 'programada',
            origen: 'web_cliente',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-2',
            clienteNombre: 'Segundo Llego Antes',
            clienteTelefono: '60000002',
            servicioId: 's-1',
            servicioNombre: 'Vacunación',
            servicioPrecio: 20,
            servicioDuracion: 30,
            pacienteId: 'pac-2',
            pacienteNombre: 'Firulais',
          },
        ];
      }
      if (path.startsWith('/reportes/mi-desempeno')) {
        return { totalCitas: 0, comisionTotal: 0, propinaTotal: 0 };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    const btnSegundo = (await screen.findByRole('button', {
      name: /Iniciar atención \(Segundo Llego Antes\)/i,
    })) as HTMLButtonElement;
    expect(btnSegundo.disabled).toBe(false);

    fireEvent.click(btnSegundo);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/citas/c-2/estado',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ estado: 'en_curso' }),
        }),
      );
    });
  });

  it('mantiene la regla de un solo cliente en atención cuando ya hay uno en curso y la explica en la interfaz', async () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const now = Date.now();
    const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'v-emp',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path.startsWith('/citas')) {
        return [
          {
            id: 'c-1',
            inicioEstimado: iso(-10),
            finEstimado: iso(20),
            estado: 'en_curso',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-1',
            clienteNombre: 'Carlos Mendoza',
            clienteTelefono: '60000001',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 35,
            servicioDuracion: 30,
            pacienteId: 'pac-1',
            pacienteNombre: 'Rocky',
          },
          {
            id: 'c-2',
            inicioEstimado: iso(30),
            finEstimado: iso(60),
            estado: 'programada',
            origen: 'web_cliente',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-2',
            clienteNombre: 'Andrés Paredes',
            clienteTelefono: '60000002',
            servicioId: 's-2',
            servicioNombre: 'Vacunación',
            servicioPrecio: 22,
            servicioDuracion: 30,
            pacienteId: 'pac-2',
            pacienteNombre: 'Max',
          },
          {
            id: 'c-done',
            inicioEstimado: iso(-90),
            finEstimado: iso(-60),
            estado: 'completada',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-3',
            clienteNombre: 'Laura Gómez',
            clienteTelefono: '60000003',
            servicioId: 's-1',
            servicioNombre: 'Consulta general',
            servicioPrecio: 30,
            servicioDuracion: 30,
            pacienteId: 'pac-3',
            pacienteNombre: 'Toby',
          },
        ];
      }
      if (path.startsWith('/reportes/mi-desempeno')) {
        return { totalCitas: 1, comisionTotal: 15, propinaTotal: 5 };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const { rerender } = render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    expect(
      await screen.findByText(/Cobra o finaliza la atención en curso antes de pasar a otro turno\./i),
    ).toBeTruthy();
    expect(screen.queryByText(/silla/i)).toBeNull();
    expect(screen.getByText(/Toby/)).toBeTruthy();

    const btnEspera = screen.getByRole('button', {
      name: /Iniciar atención \(Andrés Paredes\)/i,
    }) as HTMLButtonElement;
    expect(btnEspera.disabled).toBe(true);

    const tenantBarberia: TenantPublica = {
      ...tenantVet,
      nombreComercial: 'Barbería Central',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };
    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <MiSillaPage />
      </TenantProvider>,
    );

    expect(
      await screen.findByText(/Cobra o finaliza la atención en silla antes de pasar a otro cliente\./i),
    ).toBeTruthy();
    const btnBarberia = screen.getByRole('button', {
      name: /Pasar a silla \(Andrés Paredes\)/i,
    }) as HTMLButtonElement;
    expect(btnBarberia.disabled).toBe(true);
  });

  it('pide confirmación con ConfirmDialog antes de cancelar una cita desde Mi silla / Mi turno', async () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const now = Date.now();
    const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

    let patchCalls = 0;
    let resolverPatch!: (value: { id: string; estado: string }) => void;
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/auth/me') {
        return {
          userId: 'v-emp',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path.startsWith('/citas?fecha=')) {
        return [
          {
            id: 'c-pend-1',
            inicioEstimado: iso(30),
            finEstimado: iso(60),
            estado: 'programada',
            origen: 'manual',
            empleadoId: 'v-emp',
            empleadoNombre: 'Dr. Mateo',
            clienteId: 'cli-2',
            clienteNombre: 'Andrés Paredes',
            clienteTelefono: '60000002',
            servicioId: 's-2',
            servicioNombre: 'Vacunación',
            servicioPrecio: 22,
            servicioDuracion: 30,
          },
        ];
      }
      if (path.startsWith('/reportes/mi-desempeno')) {
        return { totalCitas: 0, comisionTotal: 0, propinaTotal: 0 };
      }
      if (path === '/citas/c-pend-1/estado' && opts?.method === 'PATCH') {
        patchCalls += 1;
        return new Promise((resolve) => {
          resolverPatch = resolve;
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <MiSillaPage />
      </TenantProvider>,
    );

    await screen.findByText('Siguientes turnos');

    fireEvent.click(screen.getByRole('button', { name: 'Opciones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(mockedFetchApi).not.toHaveBeenCalledWith('/citas/c-pend-1/estado', expect.anything());
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText('¿Cancelar esta cita?')).toBeTruthy();

    const btnConfirmar = screen.getByRole('button', { name: 'Cancelar cita' }) as HTMLButtonElement;
    fireEvent.click(btnConfirmar);
    fireEvent.click(btnConfirmar);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/c-pend-1/estado', {
        method: 'PATCH',
        body: JSON.stringify({ estado: 'cancelada' }),
      });
    });
    expect(patchCalls).toBe(1);
    expect(btnConfirmar.disabled).toBe(true);

    resolverPatch({ id: 'c-pend-1', estado: 'cancelada' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });

  it('en viewport móvil (< 768px) muestra la vista Hoy sin cifras ni Mi desempeño y abre Cobrar móvil', async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      useAdminStore.getState().login(
        { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
        'veterinaria-piloto',
      );
      const now = Date.now();
      const iso = (offsetMin: number) => new Date(now + offsetMin * 60_000).toISOString();

      mockedFetchApi.mockImplementation(async (path: string) => {
        if (path === '/auth/me') {
          return {
            userId: 'v-emp',
            tenantId: 't-vet',
            tenantSlug: 'veterinaria-piloto',
            rol: 'empleado',
            nombreCompleto: 'Dr. Mateo',
          };
        }
        if (path.startsWith('/citas')) {
          return [
            {
              id: 'c-1',
              inicioEstimado: iso(-10),
              finEstimado: iso(20),
              estado: 'en_curso',
              origen: 'manual',
              empleadoId: 'v-emp',
              empleadoNombre: 'Dr. Mateo',
              clienteId: 'cli-1',
              clienteNombre: 'Carlos Mendoza',
              clienteTelefono: '60000001',
              servicioId: 's-1',
              servicioNombre: 'Consulta general',
              servicioPrecio: 35,
              servicioDuracion: 30,
              pacienteId: 'pac-1',
              pacienteNombre: 'Firulais',
            },
            {
              id: 'c-done',
              inicioEstimado: iso(-90),
              finEstimado: iso(-60),
              estado: 'completada',
              origen: 'manual',
              empleadoId: 'v-emp',
              empleadoNombre: 'Dr. Mateo',
              clienteId: 'cli-3',
              clienteNombre: 'Laura Gómez',
              clienteTelefono: '60000003',
              servicioId: 's-1',
              servicioNombre: 'Consulta general',
              servicioPrecio: 30,
              servicioDuracion: 30,
            },
          ];
        }
        if (path.startsWith('/reportes/mi-desempeno')) {
          return { totalCitas: 1, comisionTotal: 15, propinaTotal: 5 };
        }
        return [];
      });

      render(
        <TenantProvider tenant={tenantVet}>
          <MiSillaPage />
        </TenantProvider>,
      );

      expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeTruthy();
      expect(screen.getByText('Ahora · en atención')).toBeTruthy();
      expect(screen.getByText('Atendidos hoy (1)')).toBeTruthy();
      expect(screen.queryByText('Mi desempeño')).toBeNull();
      expect(screen.queryByText('Resumen del día')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Cobrar $35.00' }));
      expect(await screen.findByRole('button', { name: 'Cobrar $35.00 · Efectivo' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
