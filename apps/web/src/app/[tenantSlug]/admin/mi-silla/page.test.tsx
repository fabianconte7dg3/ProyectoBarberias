import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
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
    expect(screen.queryByText(/Mi Silla/i)).toBeNull();
  });
});
