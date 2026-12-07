import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import SuperAdminTenantsPage from './page';
import { ToastProvider } from '@/components/ui/toast';
import { fetchApi } from '@/lib/api';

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

const PLANES_MOCK = [
  { id: 'basico', nombre: 'Básico', precioMensual: 35, maxEmpleados: 3, maxServicios: 25 },
  { id: 'pro', nombre: 'Pro', precioMensual: 65, maxEmpleados: 10, maxServicios: 50 },
];

const TENANTS_MOCK = [
  {
    id: 't-1',
    nombreComercial: 'Barbería Central',
    slug: 'barberia-central',
    planSuscripcion: 'basico' as const,
    estadoBarberia: 'activo' as const,
    bloqueadoPorPlataforma: false,
    adminEmail: 'sofia@central.com',
    adminNombre: 'Sofía Navarro',
    createdAt: '2026-10-01T10:00:00.000Z',
    totalEmpleados: 4,
    totalCitasMes: 90,
    totalFacturadoMes: 2100,
  },
];

function renderTenantsPage() {
  return render(
    <ToastProvider>
      <SuperAdminTenantsPage />
    </ToastProvider>,
  );
}

describe('SuperAdminTenantsPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/super-admin/tenants') return TENANTS_MOCK;
      if (path === '/super-admin/planes') return PLANES_MOCK;
      return {};
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('pide confirmación con ConfirmDialog antes de cambiar el plan', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const alertSpy = vi.spyOn(window, 'alert');

    renderTenantsPage();

    const planSelect = await screen.findByLabelText('Plan de Barbería Central');
    fireEvent.change(planSelect, { target: { value: 'pro' } });

    expect(await screen.findByText('¿Cambiar plan de suscripción?')).toBeTruthy();
    expect(mockedFetchApi).not.toHaveBeenCalledWith(
      '/super-admin/tenants/t-1/plan',
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar plan' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/super-admin/tenants/t-1/plan',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ plan: 'pro' }),
        }),
      );
    });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('pide confirmación con ConfirmDialog antes de suspender un negocio', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const alertSpy = vi.spyOn(window, 'alert');

    renderTenantsPage();

    const estadoSelect = await screen.findByLabelText('Estado de Barbería Central');
    fireEvent.change(estadoSelect, { target: { value: 'suspendido_pago' } });

    expect(await screen.findByText('¿Suspender negocio por falta de pago?')).toBeTruthy();
    expect(mockedFetchApi).not.toHaveBeenCalledWith(
      '/super-admin/tenants/t-1/estado',
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByText('¿Suspender negocio por falta de pago?')).toBeNull();
    });

    expect(mockedFetchApi).not.toHaveBeenCalledWith(
      '/super-admin/tenants/t-1/estado',
      expect.anything(),
    );
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
