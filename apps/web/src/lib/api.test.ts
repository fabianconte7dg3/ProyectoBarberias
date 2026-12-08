import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fetchApi } from './api';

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

function seedSessions(impersonating = false) {
  localStorage.setItem(
    'admin-storage',
    JSON.stringify({
      state: {
        user: { id: 'u-a', nombreCompleto: 'Admin A', rol: 'admin' },
        tenantSlug: 'negocio-a',
        impersonation: impersonating
          ? { active: true, superAdminEmail: 'root@volumetrix.com' }
          : null,
      },
      version: 0,
    }),
  );
  localStorage.setItem('super_jwt', 'super-token-123');
}

describe('fetchApi (aislamiento de limpieza 401)', () => {
  beforeEach(() => {
    installMockStorage();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    '/auth/login/staff',
    '/auth/login/admin',
    '/super-admin/login',
    '/super-admin/login/verificar-totp',
    '/super-admin/activar-admin',
    '/usuarios/activar',
    '/usuarios/activacion/verificar',
  ])('un 401 en %s no borra la sesión cacheada de negocio A ni super_jwt', async (endpoint) => {
    seedSessions();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Credenciales inválidas' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(
      fetchApi(endpoint, { method: 'POST', body: '{}' }),
    ).rejects.toThrow('Credenciales inválidas');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const adminStored = JSON.parse(localStorage.getItem('admin-storage') || '{}');
    expect(adminStored.state?.tenantSlug).toBe('negocio-a');
    expect(adminStored.state?.user?.id).toBe('u-a');
    expect(localStorage.getItem('super_jwt')).toBe('super-token-123');
  });

  it('un 401 en sesión/impersonación de negocio limpia admin-storage pero preserva super_jwt para /super-admin', async () => {
    seedSessions(true);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Token expirado' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 't1', slug: 'negocio-a' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    await expect(fetchApi('/auth/me')).rejects.toThrow('Token expirado');

    const adminStored = JSON.parse(localStorage.getItem('admin-storage') || '{}');
    expect(adminStored.state).toEqual({
      user: null,
      tenantSlug: null,
      impersonation: null,
    });
    expect(localStorage.getItem('super_jwt')).toBe('super-token-123');

    // /super-admin sigue autenticándose con super_jwt aunque haya expirado la impersonación
    const tenants = await fetchApi<Array<{ id: string }>>('/super-admin/tenants');
    expect(tenants).toEqual([{ id: 't1', slug: 'negocio-a' }]);
    const secondHeaders = (fetchSpy.mock.calls[1][1]?.headers ?? {}) as Record<string, string>;
    expect(secondHeaders.Authorization).toBe('Bearer super-token-123');
  });

  it('un 401 en endpoint protegido de /super-admin limpia super_jwt pero preserva admin-storage', async () => {
    seedSessions();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Token de SuperAdmin inválido' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(fetchApi('/super-admin/tenants')).rejects.toThrow(
      'Token de SuperAdmin inválido',
    );

    expect(localStorage.getItem('super_jwt')).toBeNull();
    const adminStored = JSON.parse(localStorage.getItem('admin-storage') || '{}');
    expect(adminStored.state?.tenantSlug).toBe('negocio-a');
    expect(adminStored.state?.user?.id).toBe('u-a');
  });
});
