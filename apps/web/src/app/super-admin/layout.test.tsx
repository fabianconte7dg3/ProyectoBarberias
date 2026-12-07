import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import SuperAdminLayout from './layout';
import { fetchApi } from '@/lib/api';

const pushMock = vi.fn();
let currentPathname = '/super-admin';

vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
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

describe('SuperAdminLayout', () => {
  beforeEach(() => {
    currentPathname = '/super-admin';
    pushMock.mockReset();
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('abre y cierra el menú móvil al presionar el botón de menú y Escape', async () => {
    mockedFetchApi.mockResolvedValueOnce({ necesitaSetup: false });

    render(
      <SuperAdminLayout>
        <div>Contenido</div>
      </SuperAdminLayout>,
    );

    const openBtn = await screen.findByRole('button', { name: 'Abrir menú' });
    fireEvent.click(openBtn);

    const mobileDialog = await screen.findByRole('dialog', { name: 'Menú de Super Admin' });
    expect(mobileDialog).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Menú de Super Admin' })).toBeNull();
    });
  });

  it('tras completar /super-admin/setup vuelve a verificar status y renderiza el panel sin quedar en skeleton', async () => {
    mockedFetchApi
      .mockResolvedValueOnce({ necesitaSetup: true })
      .mockResolvedValueOnce({ necesitaSetup: false });

    const { container, rerender } = render(
      <SuperAdminLayout>
        <div>Dashboard SuperAdmin</div>
      </SuperAdminLayout>,
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/super-admin/setup');
    });
    expect(screen.queryByText('Dashboard SuperAdmin')).toBeNull();
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);

    // Simula la navegación al asistente de setup
    currentPathname = '/super-admin/setup';
    rerender(
      <SuperAdminLayout>
        <div>Wizard de Setup</div>
      </SuperAdminLayout>,
    );
    expect(screen.getByText('Wizard de Setup')).toBeTruthy();

    // Simula router.push('/super-admin') al completar el setup
    currentPathname = '/super-admin';
    rerender(
      <SuperAdminLayout>
        <div>Dashboard SuperAdmin</div>
      </SuperAdminLayout>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Dashboard SuperAdmin')).not.toBeNull();
    });
    expect(mockedFetchApi).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(0);
  });
});
