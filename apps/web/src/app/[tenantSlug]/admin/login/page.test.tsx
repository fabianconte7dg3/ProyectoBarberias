import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import AdminLoginPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi, ApiError } from '@/lib/api';
import { useAdminStore } from '@/lib/adminStore';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'vet-demo' }),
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

const tenantVeterinaria: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  telefonoNegocio: null,
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('AdminLoginPage', () => {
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
    mockedFetchApi.mockReset();
    pushMock.mockReset();
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra directamente el formulario de administrador si GET /auth/staff/:slug devuelve lista vacía', async () => {
    mockedFetchApi.mockResolvedValueOnce([]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Acceso Administrador/i)).not.toBeNull();
    });

    expect(screen.queryByText(/¿Quién está ingresando\?/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /PIN Staff/i })).toBeNull();
    expect(screen.queryByPlaceholderText('carlos@barberia.com')).toBeNull();
    expect(screen.queryByPlaceholderText('admin@negocio.com')).not.toBeNull();
  });

  it('muestra el selector de perfiles cuando hay staff y permite cambiar a login de admin', async () => {
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'u1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
    ]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Dra. Sofía')).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: /Iniciar Sesión como Administrador/i }));
    expect(screen.queryByText(/Acceso Administrador/i)).not.toBeNull();
    expect(screen.queryByRole('button', { name: /PIN Staff/i })).not.toBeNull();
  });

  it('filtra al rol admin del selector de PIN y muestra el formulario de administrador si solo hay admin', async () => {
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'a1', nombreCompleto: 'Dr. Carlos (Dueño)', rol: 'admin' },
    ]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Acceso Administrador/i)).not.toBeNull();
    });

    expect(screen.queryByText('Dr. Carlos (Dueño)')).toBeNull();
    expect(screen.queryByText(/¿Quién está ingresando\?/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /PIN Staff/i })).toBeNull();
  });

  it('excluye al rol admin del selector de perfiles cuando coexiste con staff con PIN', async () => {
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'a1', nombreCompleto: 'Dr. Carlos (Dueño)', rol: 'admin' },
      { id: 'u1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
      { id: 'u2', nombreCompleto: 'Recepción Ana', rol: 'recepcion' },
    ]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Dra. Sofía')).not.toBeNull();
    });

    expect(screen.queryByText('Recepción Ana')).not.toBeNull();
    expect(screen.queryByText('Dr. Carlos (Dueño)')).toBeNull();
  });

  it('no ofrece continuar con sesión de OTRO negocio ni la cierra al visitar /<slug>/admin/login', async () => {
    useAdminStore.getState().login(
      { id: 'qa-emp-1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );

    mockedFetchApi
      .mockResolvedValueOnce({
        userId: 'qa-emp-1',
        tenantId: 't-qa',
        tenantSlug: 'qa-test',
        rol: 'empleado',
        nombreCompleto: 'Barbero QA',
      })
      .mockResolvedValueOnce([
        { id: 'v1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
      ]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Dra. Sofía')).not.toBeNull();
    });

    expect(screen.queryByText(/Sesión activa/i)).toBeNull();
    expect(screen.queryByText('Barbero QA')).toBeNull();
    expect(screen.queryByRole('button', { name: /Mi Silla|Mi turno|Mi Agenda/i })).toBeNull();
    // La sesión de qa-test sigue intacta en el store
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
    expect(useAdminStore.getState().user?.id).toBe('qa-emp-1');
  });

  it('muestra el banner de sesión activa solo cuando /auth/me coincide con este negocio', async () => {
    useAdminStore.getState().login(
      { id: 'v1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
      'vet-demo',
    );

    mockedFetchApi
      .mockResolvedValueOnce({
        userId: 'v1',
        tenantId: 't-vet',
        tenantSlug: 'vet-demo',
        rol: 'empleado',
        nombreCompleto: 'Dra. Sofía',
      })
      .mockResolvedValueOnce([
        { id: 'v1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
      ]);

    const { rerender } = render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Sesión activa: Dra\. Sofía/i)).not.toBeNull();
    });

    expect(screen.queryByRole('button', { name: 'Mi turno' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Mi Silla/i })).toBeNull();

    const tenantBarberia: TenantPublica = {
      ...tenantVeterinaria,
      nombreComercial: 'Barbería Demo',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };
    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <AdminLoginPage />
      </TenantProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Mi silla' })).not.toBeNull();
  });

  it('envía slug en POST /auth/login/admin, no guarda sesión si falla 401 o si el servidor no confirma el slug', async () => {
    useAdminStore.getState().login(
      { id: 'qa-u1', nombreCompleto: 'Admin QA', rol: 'admin' },
      'qa-test',
    );
    mockedFetchApi
      .mockResolvedValueOnce({
        userId: 'qa-u1',
        tenantId: 't-qa',
        tenantSlug: 'qa-test',
        rol: 'admin',
        nombreCompleto: 'Admin QA',
      })
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new ApiError('Credenciales inválidas.', 401));

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('admin@negocio.com')).not.toBeNull();
    });

    fireEvent.change(screen.getByPlaceholderText('admin@negocio.com'), {
      target: { value: 'admin@qa.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'clave-qa' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ingresar como Administrador/i }));

    await waitFor(() => {
      expect(screen.queryByText('Credenciales inválidas.')).not.toBeNull();
    });

    expect(mockedFetchApi).toHaveBeenCalledWith(
      '/auth/login/admin',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          slug: 'vet-demo',
          email: 'admin@qa.com',
          password: 'clave-qa',
        }),
      }),
    );
    // La sesión previa de qa-test no fue envenenada ni borrada
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
    expect(pushMock).not.toHaveBeenCalled();

    // Si el servidor devolviera un tenantSlug distinto al de la URL, tampoco guarda sesión
    mockedFetchApi.mockResolvedValueOnce({
      message: 'Login exitoso',
      tenantSlug: 'qa-test',
      usuario: { id: 'qa-u1', nombreCompleto: 'Admin QA', rol: 'admin' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Ingresar como Administrador/i }));

    await waitFor(() => {
      expect(screen.queryByText(/Credenciales inválidas de administrador/i)).not.toBeNull();
    });
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
    expect(pushMock).not.toHaveBeenCalled();

    // Solo guarda sesión cuando el servidor confirma tenantSlug === 'vet-demo'
    mockedFetchApi.mockResolvedValueOnce({
      message: 'Login exitoso',
      tenantSlug: 'vet-demo',
      usuario: { id: 'v-admin', nombreCompleto: 'Admin Vet', rol: 'admin' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Ingresar como Administrador/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/vet-demo/admin/agenda');
    });
    expect(useAdminStore.getState().tenantSlug).toBe('vet-demo');
    expect(useAdminStore.getState().user?.id).toBe('v-admin');
  });

  it('muestra el aviso de sesión vencida una sola vez cuando fue redirigido tras un 401', async () => {
    window.sessionStorage.setItem('volumetrix:sesion-vencida', 'Tu sesión venció, vuelve a entrar');
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'u1', nombreCompleto: 'Dra. Sofía', rol: 'empleado' },
    ]);

    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <AdminLoginPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Tu sesión venció, vuelve a entrar')).toBeTruthy();
    expect(window.sessionStorage.getItem('volumetrix:sesion-vencida')).toBeNull();
  });
});
