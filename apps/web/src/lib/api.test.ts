import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ApiError,
  configurarNavegacion401ParaPruebas,
  estaRedirigiendoPor401,
  fetchApi,
  fetchApiBlob,
  fetchApiForm,
  fetchPublic,
  SESSION_EXPIRED_ACTION_MESSAGE,
  SESSION_EXPIRED_NOTICE,
  setActiveAdminTenantSlug,
} from './api';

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

function installMockSessionStorage() {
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
  vi.stubGlobal('sessionStorage', mockStorage);
  Object.defineProperty(window, 'sessionStorage', { value: mockStorage, configurable: true });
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
  let navigateSpy: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    installMockStorage();
    installMockSessionStorage();
    navigateSpy = vi.fn<(url: string) => void>();
    configurarNavegacion401ParaPruebas(navigateSpy);
    setActiveAdminTenantSlug(null);
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    configurarNavegacion401ParaPruebas();
    setActiveAdminTenantSlug(null);
    window.history.replaceState({}, '', '/');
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

  it('en /<slug>/admin/* un 401 de negocio limpia sesión, guarda aviso y redirige una sola vez aunque fallen varias peticiones', async () => {
    seedSessions();
    window.history.replaceState({}, '', '/negocio-a/admin/agenda');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ message: 'Token expirado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const resultados = await Promise.allSettled([
      fetchApi('/citas'),
      fetchApi('/servicios'),
      fetchApi('/clientes'),
    ]);

    expect(resultados.every((r) => r.status === 'rejected')).toBe(true);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith('/negocio-a/admin/login');
    expect(sessionStorage.getItem('volumetrix:sesion-vencida')).toBe(SESSION_EXPIRED_NOTICE);
    const adminStored = JSON.parse(localStorage.getItem('admin-storage') || '{}');
    expect(adminStored.state?.user).toBeNull();
  });

  it('no redirige en bucle en /<slug>/admin/login, ni en login fallido, ni en super-admin, ni en páginas públicas, ni borra super_jwt en impersonación', async () => {
    seedSessions(true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ message: 'No autorizado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    // 1. Ya en login: sin bucle ni aviso
    window.history.replaceState({}, '', '/negocio-a/admin/login');
    await expect(fetchApi('/auth/me')).rejects.toThrow('No autorizado');
    expect(navigateSpy).not.toHaveBeenCalled();

    // 2. Login fallido desde otra ruta: no borra ni redirige
    seedSessions(true);
    window.history.replaceState({}, '', '/negocio-a/admin/agenda');
    await expect(
      fetchApi('/auth/login/staff', { method: 'POST', body: '{}' }),
    ).rejects.toThrow('No autorizado');
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('admin-storage') || '{}').state?.tenantSlug).toBe('negocio-a');

    // 3. Super admin: no toca tenant ni redirige a admin/login
    window.history.replaceState({}, '', '/super-admin/tenants');
    await expect(fetchApi('/super-admin/tenants')).rejects.toThrow('No autorizado');
    expect(navigateSpy).not.toHaveBeenCalled();

    // 4. Página pública con fetchPublic: no limpia ni redirige
    seedSessions(true);
    window.history.replaceState({}, '', '/negocio-a/reservar');
    await expect(fetchPublic('/citas/publica')).rejects.toThrow('No autorizado');
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('admin-storage') || '{}').state?.tenantSlug).toBe('negocio-a');

    // 5. Impersonación expirada en /<slug>/admin/* preserva super_jwt
    window.history.replaceState({}, '', '/negocio-a/admin/agenda');
    await expect(fetchApi('/citas')).rejects.toThrow('No autorizado');
    expect(localStorage.getItem('super_jwt')).toBe('super-token-123');
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith('/negocio-a/admin/login');
  });

  it('en POST/PUT/PATCH/DELETE y subidas no navega en 401 y lanza ApiError con mensaje amigable (solo GET redirige)', async () => {
    seedSessions();
    window.history.replaceState({}, '', '/negocio-a/admin/agenda');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ message: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      await expect(fetchApi('/citas', { method, body: '{}' })).rejects.toMatchObject({
        name: 'ApiError',
        status: 401,
        message: SESSION_EXPIRED_ACTION_MESSAGE,
      });
    }

    const form = new FormData();
    form.append('file', new Blob(['img']), 'foto.jpg');
    await expect(fetchApiForm('/pacientes/p1/foto', form, 'PUT')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: SESSION_EXPIRED_ACTION_MESSAGE,
    });

    expect(navigateSpy).not.toHaveBeenCalled();
    expect(estaRedirigiendoPor401()).toBe(false);
    expect(sessionStorage.getItem('volumetrix:sesion-vencida')).toBeNull();

    // En GET (fetchApiBlob) sí redirige una vez
    await expect(fetchApiBlob('/pacientes/p1/foto')).rejects.toBeInstanceOf(ApiError);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith('/negocio-a/admin/login');
    expect(estaRedirigiendoPor401()).toBe(true);
    expect(sessionStorage.getItem('volumetrix:sesion-vencida')).toBe(SESSION_EXPIRED_NOTICE);
  });

  it('tras cerrar sesión a propósito redirige sin decir que la sesión venció', async () => {
    seedSessions();
    window.history.replaceState({}, '', '/negocio-a/admin/agenda');
    const respuesta = (status: number) =>
      new Response(JSON.stringify({}), { status, headers: { 'Content-Type': 'application/json' } });
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(respuesta(200))
      .mockResolvedValueOnce(respuesta(401));

    await fetchApi('/auth/logout', { method: 'POST' });
    await expect(fetchApi('/citas')).rejects.toBeInstanceOf(ApiError);

    expect(navigateSpy).toHaveBeenCalledWith('/negocio-a/admin/login');
    expect(sessionStorage.getItem('volumetrix:sesion-vencida')).toBeNull();
  });

  it.each(['/auth/login/admin', '/auth/me', '/super-admin/tenants/t1/impersonar'])(
    'si tras salir vuelve a haber sesión (%s), una expiración sí se avisa',
    async (entrada) => {
      seedSessions();
      window.history.replaceState({}, '', '/negocio-a/admin/agenda');
      const respuesta = (status: number) =>
        new Response(JSON.stringify({}), { status, headers: { 'Content-Type': 'application/json' } });
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(respuesta(200))
        .mockResolvedValueOnce(respuesta(200))
        .mockResolvedValueOnce(respuesta(401));

      await fetchApi('/auth/logout', { method: 'POST' });
      await fetchApi(entrada);
      seedSessions();
      await expect(fetchApi('/citas')).rejects.toBeInstanceOf(ApiError);

      expect(sessionStorage.getItem('volumetrix:sesion-vencida')).toBe(SESSION_EXPIRED_NOTICE);
    },
  );

  it('no limpia admin-storage si el tenantSlug almacenado ya pertenece a otro negocio', async () => {
    seedSessions(); // tenantSlug: 'negocio-a'
    window.history.replaceState({}, '', '/negocio-b/admin/agenda');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Token expirado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(fetchApi('/auth/me')).rejects.toThrow('Token expirado');

    const adminStored = JSON.parse(localStorage.getItem('admin-storage') || '{}');
    expect(adminStored.state?.tenantSlug).toBe('negocio-a');
    expect(adminStored.state?.user?.id).toBe('u-a');
    expect(navigateSpy).toHaveBeenCalledWith('/negocio-b/admin/login');
  });
});
