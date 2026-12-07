import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminClientesPage from './page';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'qa-test' }),
  useRouter: () => ({ push: mockPush }),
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

const mockFetchApi = vi.fn();
vi.mock('@/lib/api', () => ({
  fetchApi: (...args: unknown[]) => mockFetchApi(...args),
}));

const sampleClientes = [
  {
    id: 'c1',
    telefonoWhatsapp: '+50760001111',
    nombreCompleto: 'Carlos Mendoza',
    emailFacturacion: 'carlos@test.local',
    notasPreferencia: 'Corte clásico',
    totalAsistencias: 5,
    ausenciasStrikes: 0,
    totalGastado: 120,
    bloqueado: false,
    aceptaMarketing: true,
    createdAt: '2026-11-01T10:00:00Z',
  },
  {
    id: 'c2',
    telefonoWhatsapp: '+50760002222',
    nombreCompleto: 'Luis Gómez',
    emailFacturacion: null,
    notasPreferencia: null,
    totalAsistencias: 1,
    ausenciasStrikes: 2,
    totalGastado: 20,
    bloqueado: false,
    aceptaMarketing: false,
    createdAt: '2026-11-02T10:00:00Z',
  },
];

describe('AdminClientesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchApi.mockResolvedValue(sampleClientes);
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra búsqueda visible, filtros y estado vacío sin usar alert/confirm', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    render(<AdminClientesPage />);

    expect(await screen.findByText('Carlos Mendoza')).toBeTruthy();
    expect(screen.getByText('Luis Gómez')).toBeTruthy();

    // Búsqueda visible
    const searchInput = screen.getByPlaceholderText(/Buscar por nombre, WhatsApp o email/i);
    fireEvent.change(searchInput, { target: { value: 'Luis' } });

    expect(screen.queryByText('Carlos Mendoza')).toBeNull();
    expect(screen.getByText('Luis Gómez')).toBeTruthy();

    // Sin resultados -> EmptyState con botón para limpiar filtros
    fireEvent.change(searchInput, { target: { value: 'Inexistente' } });
    expect(screen.getByText('No se encontraron clientes con este filtro')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Limpiar filtros/i }));
    expect(screen.getByText('Carlos Mendoza')).toBeTruthy();

    // Error al bloquear muestra toast en lugar de alert()
    mockFetchApi.mockRejectedValueOnce(new Error('Fallo de red'));
    fireEvent.click(screen.getByRole('button', { name: /Bloquear a Carlos Mendoza/i }));

    await waitFor(() => {
      expect(screen.getByText('No se pudo cambiar el estado')).toBeTruthy();
    });
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});
