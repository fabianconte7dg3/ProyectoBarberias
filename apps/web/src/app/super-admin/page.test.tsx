import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import SuperAdminDashboard from './page';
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

function renderDashboard() {
  return render(
    <ToastProvider>
      <SuperAdminDashboard />
    </ToastProvider>,
  );
}

describe('SuperAdminDashboard', () => {
  beforeEach(() => {
    pushMock.mockReset();
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra skeletons en los KPIs en vez de $0.00 mientras carga', async () => {
    let resolveStats!: (value: unknown) => void;
    const statsPromise = new Promise((resolve) => {
      resolveStats = resolve;
    });

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/super-admin/stats') return statsPromise;
      if (path.startsWith('/super-admin/security-alerts')) return [];
      if (path === '/super-admin/business-metrics') return null;
      return null;
    });

    const { container } = renderDashboard();

    expect(screen.queryByText('$0.00')).toBeNull();
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);

    resolveStats({
      totalBarberias: 12,
      barberiasActivas: 10,
      barberiasSuspendidas: 2,
      mrrEstimado: 890,
      mrrEtiqueta: '+10% mensual',
      totalCitasMes: 320,
      totalFacturadoMes: 6450.5,
    });

    await waitFor(() => {
      expect(screen.getByText('$890.00')).toBeTruthy();
      expect(screen.getByText('$6450.50')).toBeTruthy();
    });
  });
});
