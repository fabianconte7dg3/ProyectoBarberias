import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import AdminPacientesPage from './page';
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
  telefonoNegocio: '60000000',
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

describe('AdminPacientesPage', () => {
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
    useAdminStore.getState().login(
      { id: 'u-vet', nombreCompleto: 'Dra. Ana', rol: 'empleado' },
      'veterinaria-piloto',
    );
    pushMock.mockReset();
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('lista pacientes, pagina con Mostrar más y filtra con debounce', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-vet',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dra. Ana',
        };
      }
      if (path === '/registros-salud/proximas?dias=30') {
        return [];
      }
      if (path === '/pacientes/buscar?limite=25&desde=0') {
        return {
          total: 2,
          items: [
            {
              id: 'pac-1',
              nombre: 'Luna',
              numeroExpediente: 1,
              especie: 'Perro',
              raza: 'Poodle',
              clienteId: 'cli-1',
              clienteNombre: 'Carlos Ruiz',
              clienteTelefono: '61112222',
              ultimaVisita: '2026-12-01',
            },
          ],
        };
      }
      if (path === '/pacientes/buscar?limite=25&desde=1') {
        return {
          total: 2,
          items: [
            {
              id: 'pac-2',
              nombre: 'Michi',
              numeroExpediente: 2,
              especie: 'Gato',
              raza: null,
              clienteId: 'cli-2',
              clienteNombre: 'Sofía Méndez',
              clienteTelefono: '62223333',
              ultimaVisita: null,
            },
          ],
        };
      }
      if (path === '/pacientes/buscar?limite=25&desde=0&q=Michi') {
        return {
          total: 1,
          items: [
            {
              id: 'pac-2',
              nombre: 'Michi',
              numeroExpediente: 2,
              especie: 'Gato',
              raza: null,
              clienteId: 'cli-2',
              clienteNombre: 'Sofía Méndez',
              clienteTelefono: '62223333',
              ultimaVisita: null,
            },
          ],
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacientesPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Luna')).toBeTruthy();
    expect(screen.getByText('EXP-0001')).toBeTruthy();
    expect(screen.getByText(/Mostrando 1 de 2 mascotas/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar más' }));
    expect(await screen.findByText('Michi')).toBeTruthy();
    expect(screen.getByText('EXP-0002')).toBeTruthy();

    const searchInput = screen.getByRole('searchbox', { name: 'Buscar pacientes' });
    fireEvent.change(searchInput, { target: { value: 'Michi' } });

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes/buscar?limite=25&desde=0&q=Michi');
    });
  });

  it('muestra próximas dosis, destaca vencidas y usa enlace WhatsApp precalculado marcando el aviso', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-vet',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'recepcion',
          nombreCompleto: 'Recepción',
        };
      }
      if (path.startsWith('/pacientes/buscar')) {
        return { total: 0, items: [] };
      }
      if (path === '/registros-salud/proximas?dias=30') {
        return [
          {
            registroId: 'reg-1',
            pacienteId: 'pac-1',
            pacienteNombre: 'Firulais',
            pacienteNumeroExpediente: 3,
            especie: 'Perro',
            clienteNombre: 'Juan Díaz',
            clienteTelefono: '63334444',
            tipo: 'vacuna',
            nombre: 'Rabia',
            fecha: '2025-12-01',
            proximaDosis: '2026-12-01',
            vencida: true,
            avisoEnviadoAt: null,
          },
        ];
      }
      if (path === '/registros-salud/reg-1/aviso' && opts?.method === 'PATCH') {
        return {
          id: 'reg-1',
          avisoEnviadoAt: '2026-12-07T15:00:00.000Z',
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacientesPage />
      </TenantProvider>,
    );

    const proximasTab = await screen.findByRole('tab', { name: /Próximas dosis/i });
    await waitFor(() => expect(proximasTab.textContent).toContain('1'));

    fireEvent.click(proximasTab);

    expect(await screen.findByText('Vencida')).toBeTruthy();
    expect(screen.getByText('EXP-0003')).toBeTruthy();
    expect(screen.getByText('Vacuna: Rabia')).toBeTruthy();

    const waLink = screen.getByRole('link', { name: /Avisar por WhatsApp/i });
    expect(waLink.getAttribute('target')).toBe('_blank');
    expect(waLink.getAttribute('rel')).toBe('noopener noreferrer');
    const waUrl = waLink.getAttribute('href') || '';
    expect(waUrl).toContain('https://wa.me/50763334444?text=');
    const decoded = decodeURIComponent(waUrl.split('?text=')[1]);
    expect(decoded).toContain('Hola Juan Díaz, le escribimos de Veterinaria Piloto.');
    expect(decoded).toContain('A Firulais le tocaba la vacuna Rabia');
    expect(decoded).toContain('Puede reservar aquí:');

    fireEvent.click(waLink);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/registros-salud/reg-1/aviso', {
        method: 'PATCH',
      });
    });
    expect(await screen.findByText(/Avisado el/i)).toBeTruthy();
  });
});
