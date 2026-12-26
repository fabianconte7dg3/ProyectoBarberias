import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminConfiguracionPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({
    currentUser: { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' },
    isChecking: false,
    isAuthorized: true,
  }),
}));

vi.mock('@/components/admin/AdminPageHeader', () => ({
  AdminPageHeader: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      <div>{children}</div>
    </header>
  ),
}));

vi.mock('@/components/admin/HorarioLocalCard', () => ({
  HorarioLocalCard: () => <div data-testid="horario-local-card" />,
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, fetchApi: vi.fn(), fetchApiForm: vi.fn() };
});

const mockedFetchApi = vi.mocked(fetchApi);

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

describe('AdminConfiguracionPage - Ausencias', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/audit')) return [];
      if (path === '/horarios/bloqueos-historial') {
        return [
          {
            id: 'blq-admin-1',
            tipo: 'vacaciones',
            inicio: '2026-12-20T09:00:00Z',
            fin: '2026-12-21T18:00:00Z',
            notas: 'Descanso anual',
            empleado: { nombreCompleto: 'Carlos Ruiz', rol: 'empleado' },
          },
          {
            id: 'blq-lock-1',
            tipo: 'lock_reserva',
            inicio: '2026-12-22T10:00:00Z',
            fin: '2026-12-22T10:30:00Z',
            empleado: { nombreCompleto: 'Carlos Ruiz', rol: 'empleado' },
          },
        ];
      }
      if (path === '/usuarios/configuracion/identidad') {
        return {
          nombreComercial: 'Barbería Demo',
          ruc: null,
          telefonoNegocio: '61234567',
          direccion: 'Calle 5, local 2',
          colorPrimario: '#0f766e',
          logoUrl: null,
        };
      }
      if (path === '/horarios/bloqueos/blq-admin-1') {
        return { success: true, id: 'blq-admin-1' };
      }
      throw new Error(`Unexpected path: ${path}`);
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('permite quitar un bloqueo en la pestaña Ausencias con ConfirmDialog y oculta la acción para lock_reserva', async () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminConfiguracionPage />
      </TenantProvider>,
    );

    const tabAusencias = await screen.findByRole('tab', { name: /Ausencias y Licencias/i });
    fireEvent.click(tabAusencias);

    expect(await screen.findByText('Descanso anual')).toBeTruthy();

    const quitarBtns = screen.getAllByRole('button', { name: /Quitar bloqueo de Carlos Ruiz/i });
    expect(quitarBtns).toHaveLength(1);

    fireEvent.click(quitarBtns[0]);
    expect(await screen.findByText(/¿Quitar ausencia o bloqueo\?/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Quitar bloqueo$/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/bloqueos/blq-admin-1', {
        method: 'DELETE',
      });
    });

    await waitFor(() => {
      expect(screen.queryByText('Descanso anual')).toBeNull();
    });
    expect(screen.getByText(/Bloqueo eliminado correctamente/i)).toBeTruthy();
  });

  it('permite editar la dirección del negocio en la pestaña Identidad y la envía al guardar', async () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminConfiguracionPage />
      </TenantProvider>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Identidad/i }));
    const input = (await screen.findByLabelText(/Dirección/i)) as HTMLInputElement;
    expect(input.value).toBe('Calle 5, local 2');

    fireEvent.change(input, { target: { value: '  Avenida Central 10  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Identidad del Negocio/i }));

    await waitFor(() => {
      const llamada = mockedFetchApi.mock.calls.find(
        ([path, opts]) =>
          path === '/usuarios/configuracion/identidad' && (opts as RequestInit)?.method === 'PATCH',
      );
      expect(llamada).toBeTruthy();
      expect(JSON.parse((llamada![1] as RequestInit).body as string).direccion).toBe(
        'Avenida Central 10',
      );
    });
  });

  it('la pestaña Identidad muestra el editor de logo con el archivo subido y el enlace plegado', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/audit')) return [];
      if (path === '/horarios/bloqueos-historial') return [];
      if (path === '/usuarios/configuracion/identidad') {
        return {
          nombreComercial: 'Barbería Demo',
          ruc: null,
          telefonoNegocio: null,
          direccion: null,
          colorPrimario: '#0f766e',
          logoUrl: 'https://cdn.example/l.png',
          logoArchivoUrl: '/tenants/publico/barberia-demo/logo?v=9',
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminConfiguracionPage />
      </TenantProvider>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Identidad/i }));
    expect(await screen.findByRole('button', { name: /Cambiar logo/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Quitar logo/ })).toBeTruthy();
    expect(screen.getByText(/Se usa el archivo subido/)).toBeTruthy();
    expect(screen.getByText('Usar un enlace en vez de un archivo').closest('details')?.hasAttribute('open')).toBe(false);
    expect((screen.getByTestId('logo-vista-previa') as HTMLImageElement).src).toContain(
      '/tenants/publico/barberia-demo/logo?v=9',
    );
  });
});
