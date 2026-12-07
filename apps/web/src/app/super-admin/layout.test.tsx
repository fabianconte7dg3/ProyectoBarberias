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
});
