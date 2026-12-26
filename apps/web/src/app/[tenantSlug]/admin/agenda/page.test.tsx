import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import AdminAgendaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'vet-demo' }),
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({
    currentUser: { id: 'admin-1', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
    isChecking: false,
    isAuthorized: true,
  }),
}));

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

const tenantVet: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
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

describe('AdminAgendaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'e1', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
          { id: 'e2', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
        ];
      }
      if (path.startsWith('/citas')) {
        return [];
      }
      return [];
    });
  });

  afterEach(() => cleanup());

  it('muestra "En atención" en la leyenda para veterinaria y "En silla" para barbería', async () => {
    const { rerender } = render(
      <TenantProvider tenant={tenantVet}>
        <AdminAgendaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('En atención')).not.toBeNull();
    });
    expect(screen.queryByText('En silla')).toBeNull();

    const tenantBarberia: TenantPublica = {
      ...tenantVet,
      nombreComercial: 'Barbería Demo',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };

    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <AdminAgendaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('En silla')).not.toBeNull();
    });
  });

  it('sigue mostrando en la agenda interna a integrantes con recibeReservas=false', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/auth/staff/')) {
        return [
          { id: 'e1', nombreCompleto: 'Dra. Sofía', rol: 'admin', recibeReservas: false },
          { id: 'e2', nombreCompleto: 'Dr. Mateo', rol: 'empleado', recibeReservas: false },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminAgendaPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryAllByText('Dra. Sofía').length).toBeGreaterThan(0);
      expect(screen.queryAllByText('Dr. Mateo').length).toBeGreaterThan(0);
    });
  });

  it('en viewport móvil (< 768px) muestra la vista Hoy sin parrilla, filtros por profesional ni venta mostrador', async () => {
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

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminAgendaPage />
      </TenantProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Hoy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sin reserva' })).toBeTruthy();
    expect(screen.queryByText('Parrilla')).toBeNull();
    expect(screen.queryByText('Venta mostrador')).toBeNull();
  });
});
