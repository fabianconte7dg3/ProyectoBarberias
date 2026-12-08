import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminConfiguracionPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
  useRouter: () => ({ push: vi.fn() }),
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

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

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
});
