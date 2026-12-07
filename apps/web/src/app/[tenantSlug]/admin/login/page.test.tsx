import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import AdminLoginPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'vet-demo' }),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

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
    mockedFetchApi.mockReset();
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
});
