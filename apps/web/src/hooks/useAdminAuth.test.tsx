import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import {
  AdminAuthContext,
  ERROR_BACKOFF_DELAYS_MS,
  FOCUS_REVALIDATE_INTERVAL_MS,
  isForbiddenError,
  isUnauthorizedError,
  useAdminAuth,
} from './useAdminAuth';
import { useAdminStore } from '@/lib/adminStore';
import {
  ApiError,
  configurarNavegacion401ParaPruebas,
  fetchApi,
  setActiveAdminTenantSlug,
} from '@/lib/api';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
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

function installMockStorage() {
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
  return mockStorage;
}

describe('useAdminAuth', () => {
  beforeEach(() => {
    const mockStorage = installMockStorage();
    useAdminStore.persist.setOptions({ storage: createJSONStorage(() => mockStorage) });
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    setActiveAdminTenantSlug(null);
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
  });

  afterEach(() => {
    configurarNavegacion401ParaPruebas();
    cleanup();
    setActiveAdminTenantSlug(null);
  });

  it('redirige a login del tenant actual si /auth/me pertenece a OTRO negocio, sin cerrar la sesión ajena', async () => {
    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockResolvedValueOnce({
      userId: 'u1',
      tenantId: 't-qa',
      tenantSlug: 'qa-test',
      rol: 'empleado',
      nombreCompleto: 'Barbero QA',
    });

    const { result } = renderHook(() =>
      useAdminAuth({ tenantSlug: 'veterinaria-piloto', requiredRole: 'empleado' }),
    );

    expect(result.current.currentUser).toBeNull();
    expect(result.current.isAuthorized).toBe(false);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/veterinaria-piloto/admin/login');
    });

    expect(result.current.isAuthorized).toBe(false);
    expect(result.current.currentUser).toBeNull();
    // La sesión de qa-test debe seguir intacta en el store
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
    expect(useAdminStore.getState().user?.nombreCompleto).toBe('Barbero QA');
  });

  it('autoriza y sincroniza al usuario cuando /auth/me coincide con el tenantSlug', async () => {
    mockedFetchApi.mockResolvedValueOnce({
      userId: 'u1',
      tenantId: 't-qa',
      tenantSlug: 'qa-test',
      rol: 'empleado',
      nombreCompleto: 'Barbero QA',
    });

    const { result } = renderHook(() =>
      useAdminAuth({ tenantSlug: 'qa-test', requiredRole: 'empleado' }),
    );

    await waitFor(() => {
      expect(result.current.isAuthorized).toBe(true);
    });

    expect(result.current.currentUser).toEqual({
      id: 'u1',
      nombreCompleto: 'Barbero QA',
      rol: 'empleado',
    });
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('no cierra sesión en error de red si el store pertenece al mismo negocio, y bloquea si pertenece a otro', async () => {
    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const sameTenant = renderHook(() =>
      useAdminAuth({ tenantSlug: 'qa-test', requiredRole: 'empleado' }),
    );

    await waitFor(() => {
      expect(sameTenant.result.current.isAuthorized).toBe(true);
    });
    expect(sameTenant.result.current.currentUser?.nombreCompleto).toBe('Barbero QA');
    expect(pushMock).not.toHaveBeenCalled();

    sameTenant.unmount();

    mockedFetchApi.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const otherTenant = renderHook(() =>
      useAdminAuth({ tenantSlug: 'veterinaria-piloto', requiredRole: 'empleado' }),
    );

    await waitFor(() => {
      expect(otherTenant.result.current.isChecking).toBe(false);
    });
    expect(otherTenant.result.current.isAuthorized).toBe(false);
    expect(otherTenant.result.current.currentUser).toBeNull();
    // La sesión de qa-test sigue viva
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
  });

  it('cierra sesión y redirige a login cuando /auth/me responde 401', async () => {
    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockRejectedValueOnce(new ApiError('Token inválido', 401));

    const { result } = renderHook(() =>
      useAdminAuth({ tenantSlug: 'qa-test' }),
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/qa-test/admin/login');
    });

    expect(result.current.isAuthorized).toBe(false);
    expect(useAdminStore.getState().user).toBeNull();
    expect(useAdminStore.getState().tenantSlug).toBeNull();
  });

  it('no llama router.push en 401 cuando api.ts ya inició la redirección al login', async () => {
    const actualApi = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
    const navigateSpy = vi.fn<(url: string) => void>();
    actualApi.configurarNavegacion401ParaPruebas(navigateSpy);
    window.history.replaceState({}, '', '/qa-test/admin/agenda');
    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Token expirado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    mockedFetchApi.mockImplementationOnce((endpoint, opts) => actualApi.fetchApi(endpoint, opts));

    const { result } = renderHook(() => useAdminAuth({ tenantSlug: 'qa-test' }));

    await waitFor(() => {
      expect(result.current.isChecking).toBe(false);
    });

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith('/qa-test/admin/login');
    expect(pushMock).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
    window.history.replaceState({}, '', '/');
  });

  it('saca a la pestaña vieja al login cuando otra pestaña inicia sesión en otro negocio (storage / focus)', async () => {
    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockResolvedValueOnce({
      userId: 'u1',
      tenantId: 't-qa',
      tenantSlug: 'qa-test',
      rol: 'empleado',
      nombreCompleto: 'Barbero QA',
    });

    const { result } = renderHook(() =>
      useAdminAuth({ tenantSlug: 'qa-test' }),
    );

    await waitFor(() => {
      expect(result.current.isAuthorized).toBe(true);
    });

    // Otra pestaña inicia sesión en veterinaria-piloto
    const newStoragePayload = JSON.stringify({
      state: {
        user: { id: 'v1', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
        tenantSlug: 'veterinaria-piloto',
        impersonation: null,
      },
      version: 0,
    });
    localStorage.setItem('admin-storage', newStoragePayload);
    mockedFetchApi.mockResolvedValueOnce({
      userId: 'v1',
      tenantId: 't-vet',
      tenantSlug: 'veterinaria-piloto',
      rol: 'admin',
      nombreCompleto: 'Dra. Sofía',
    });

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'admin-storage',
          newValue: newStoragePayload,
        }),
      );
    });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/qa-test/admin/login');
    });
    expect(result.current.isAuthorized).toBe(false);
    expect(result.current.currentUser).toBeNull();
    // La nueva sesión de veterinaria-piloto en localStorage no fue borrada
    expect(JSON.parse(localStorage.getItem('admin-storage') || '{}').state?.tenantSlug).toBe(
      'veterinaria-piloto',
    );
  });

  it('fetchApi aborta la siguiente acción de negocio si localStorage cambió a otro tenantSlug', async () => {
    const actualLib = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    localStorage.setItem(
      'admin-storage',
      JSON.stringify({
        state: {
          user: { id: 'v1', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
          tenantSlug: 'veterinaria-piloto',
          impersonation: null,
        },
        version: 0,
      }),
    );
    actualLib.setActiveAdminTenantSlug('qa-test');

    const mismatchListener = vi.fn();
    window.addEventListener(actualLib.TENANT_MISMATCH_EVENT, mismatchListener);

    await expect(actualLib.fetchApi('/citas', { method: 'POST', body: '{}' })).rejects.toThrow(
      /otro negocio/i,
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mismatchListener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem('admin-storage') || '{}').state?.tenantSlug).toBe(
      'veterinaria-piloto',
    );

    window.removeEventListener(actualLib.TENANT_MISMATCH_EVENT, mismatchListener);
    actualLib.setActiveAdminTenantSlug(null);
    fetchSpy.mockRestore();
  });

  it('decide SOLO por status numérico cuando el error trae status (no desloguea en 500/503 con palabras clave)', async () => {
    const err500 = new ApiError('Error en base de datos validando token y sesión', 500);
    const err503 = new ApiError('Servicio de sesión sin permisos suficientes temporalmente', 503);
    expect(isUnauthorizedError(err500)).toBe(false);
    expect(isForbiddenError(err500)).toBe(false);
    expect(isUnauthorizedError(err503)).toBe(false);
    expect(isForbiddenError(err503)).toBe(false);

    useAdminStore.getState().login(
      { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );
    mockedFetchApi.mockRejectedValueOnce(err500);

    const { result } = renderHook(() => useAdminAuth({ tenantSlug: 'qa-test' }));
    await waitFor(() => {
      expect(result.current.isAuthorized).toBe(true);
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(useAdminStore.getState().user?.id).toBe('u1');
  });

  it('entra en estado de error sin cerrar sesión ni mostrar datos ante 500/429 sin verificación previa, y reintenta con backoff', async () => {
    vi.useFakeTimers();
    try {
      useAdminStore.getState().login(
        { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'qa-only' as never },
        'qa-test',
      );
      mockedFetchApi
        .mockRejectedValueOnce(new ApiError('Rate limit', 429))
        .mockRejectedValueOnce(new ApiError('Error interno', 500))
        .mockResolvedValueOnce({
          userId: 'v1',
          tenantId: 't-vet',
          tenantSlug: 'veterinaria-piloto',
          rol: 'admin',
          nombreCompleto: 'Dra. Sofía',
        });

      const { result } = renderHook(() =>
        useAdminAuth({ tenantSlug: 'veterinaria-piloto' }),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isChecking).toBe(false);
      expect(result.current.isAuthorized).toBe(false);
      expect(result.current.isError).toBe(true);
      expect(result.current.currentUser).toBeNull();
      expect(pushMock).not.toHaveBeenCalled();
      expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
      expect(mockedFetchApi).toHaveBeenCalledTimes(1);

      // Antes del primer backoff (2s) no reintenta
      await act(async () => {
        vi.advanceTimersByTime(ERROR_BACKOFF_DELAYS_MS[0] - 100);
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(1);

      // Al cumplirse el primer backoff (2s) reintenta y falla -> programa segundo backoff (4s)
      await act(async () => {
        vi.advanceTimersByTime(100);
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(2);
      expect(result.current.isError).toBe(true);

      // Antes de 4s no reintenta
      await act(async () => {
        vi.advanceTimersByTime(ERROR_BACKOFF_DELAYS_MS[1] - 100);
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(2);

      // Al cumplirse 4s reintenta y autoriza
      await act(async () => {
        vi.advanceTimersByTime(100);
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(3);
      expect(result.current.isError).toBe(false);
      expect(result.current.isAuthorized).toBe(true);
      expect(result.current.currentUser?.nombreCompleto).toBe('Dra. Sofía');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reintenta al volver el foco cuando está en estado de error sin verificación previa', async () => {
    mockedFetchApi
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        userId: 'v1',
        tenantId: 't-vet',
        tenantSlug: 'veterinaria-piloto',
        rol: 'admin',
        nombreCompleto: 'Dra. Sofía',
      });

    const { result } = renderHook(() =>
      useAdminAuth({ tenantSlug: 'veterinaria-piloto' }),
    );

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(mockedFetchApi).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => {
      expect(result.current.isAuthorized).toBe(true);
    });
    expect(mockedFetchApi).toHaveBeenCalledTimes(2);
    expect(result.current.currentUser?.nombreCompleto).toBe('Dra. Sofía');
  });

  it('no revalida /auth/me en navegación del sidebar cuando parentAuth ya verificó el mismo tenant hace más de 2 s', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AdminAuthContext.Provider
        value={{
          tenantSlug: 'qa-test',
          user: { id: 'u1', nombreCompleto: 'Barbero QA', rol: 'admin' },
          verifiedAt: Date.now() - 10_000,
        }}
      >
        {children}
      </AdminAuthContext.Provider>
    );

    const { result } = renderHook(
      () => useAdminAuth({ tenantSlug: 'qa-test', requiredRole: 'admin' }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.isAuthorized).toBe(true);
    });

    expect(mockedFetchApi).not.toHaveBeenCalled();
    expect(result.current.currentUser?.nombreCompleto).toBe('Barbero QA');
  });

  it('no revalida /auth/me en cada alt-tab dentro del intervalo de 30 s, y sí pasado el intervalo', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
      mockedFetchApi.mockResolvedValue({
        userId: 'u1',
        tenantId: 't-qa',
        tenantSlug: 'qa-test',
        rol: 'admin',
        nombreCompleto: 'Admin QA',
      });

      const { result } = renderHook(() => useAdminAuth({ tenantSlug: 'qa-test' }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isAuthorized).toBe(true);
      expect(mockedFetchApi).toHaveBeenCalledTimes(1);

      // Alt-tab a los 5s: no debe llamar /auth/me
      vi.advanceTimersByTime(5_000);
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(1);

      // Alt-tab tras cumplir 30s: sí revalida una vez
      vi.advanceTimersByTime(FOCUS_REVALIDATE_INTERVAL_MS);
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockedFetchApi).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
