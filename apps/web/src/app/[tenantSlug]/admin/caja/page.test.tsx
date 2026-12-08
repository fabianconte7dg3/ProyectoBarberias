import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminCajaPage from './page';

const mockPush = vi.fn();
let mockAuthState = {
  currentUser: { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' },
  isChecking: false,
  isAuthorized: true,
};

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'qa-test' }),
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => mockAuthState,
}));

vi.mock('@/components/admin/AdminPageHeader', () => ({
  AdminPageHeader: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      <div>{children}</div>
    </header>
  ),
}));

const mockFetchApi = vi.fn();
vi.mock('@/lib/api', () => ({
  fetchApi: (...args: unknown[]) => mockFetchApi(...args),
}));

describe('AdminCajaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = {
      currentUser: { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' },
      isChecking: false,
      isAuthorized: true,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it('no consulta /caja/balance hasta que canRender sea true', () => {
    mockAuthState = {
      currentUser: null as unknown as { id: string; nombreCompleto: string; rol: string },
      isChecking: true,
      isAuthorized: false,
    };

    render(<AdminCajaPage />);
    expect(mockFetchApi).not.toHaveBeenCalled();
  });

  it('ejecuta el flujo de dos pasos (contar -> ver diferencia y cerrar) mostrando desglose de ventas y propinas en efectivo', async () => {
    mockFetchApi
      .mockResolvedValueOnce({
        fecha: '2026-12-07',
        efectivoEsperado: 79,
        ventasEfectivo: 70,
        propinasEfectivo: 9,
        cantidadTransaccionesEfectivo: 7,
      })
      .mockResolvedValueOnce({ ok: true });

    render(<AdminCajaPage />);

    // Paso 1: Contar efectivo y ver desglose ventas + propinas
    const input = await screen.findByPlaceholderText('0.00');
    expect(screen.getByText('$79.00')).toBeTruthy();
    expect(screen.getByText(/Ventas: \$70\.00/i)).toBeTruthy();
    expect(screen.getByText(/Propinas: \$9\.00/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Realizar arqueo y cerrar caja/i })).toBeNull();

    fireEvent.change(input, { target: { value: '75.50' } });
    fireEvent.click(screen.getByRole('button', { name: /Ver diferencia/i }));

    // Paso 2: Ver diferencia y desglose antes de cerrar
    expect(await screen.findByText(/FALTANTE \(-\$3\.50\)/i)).toBeTruthy();
    expect(screen.getByText('Ventas en efectivo')).toBeTruthy();
    expect(screen.getByText('$70.00')).toBeTruthy();
    expect(screen.getByText('Propinas en efectivo')).toBeTruthy();
    expect(screen.getByText('$9.00')).toBeTruthy();
    expect(screen.getByText('Alerta de descuadre financiero')).toBeTruthy();

    const notesInput = screen.getByPlaceholderText(/Faltante de \$0\.50/i);
    fireEvent.change(notesInput, { target: { value: 'Faltó cambio en billetes' } });

    fireEvent.click(screen.getByRole('button', { name: /Realizar arqueo y cerrar caja/i }));

    await waitFor(() => {
      expect(mockFetchApi).toHaveBeenCalledWith('/caja/cerrar', {
        method: 'POST',
        body: JSON.stringify({
          efectivoDeclarado: 75.5,
          notasAdmin: 'Faltó cambio en billetes',
        }),
      });
    });

    expect(await screen.findByText(/Arqueo de caja guardado con éxito/i)).toBeTruthy();
  });
});
