import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminClientesPage from './page';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'qa-test' }),
  useRouter: () => ({ push: mockPush }),
}));

let mockCurrentUser = { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' };

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({
    currentUser: mockCurrentUser,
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
    mockCurrentUser = { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' };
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

  it('muestra la lista por tramos con "Mostrar más" sin perder búsqueda, filtros ni totales', async () => {
    const muchosClientes = Array.from({ length: 30 }, (_, i) => ({
      id: `cli-${i + 1}`,
      telefonoWhatsapp: `+5076000${String(i + 1).padStart(4, '0')}`,
      nombreCompleto: `Cliente Número ${String(i + 1).padStart(2, '0')}`,
      emailFacturacion: i === 29 ? 'ultimo@test.local' : null,
      notasPreferencia: null,
      totalAsistencias: i + 1,
      ausenciasStrikes: i === 28 ? 2 : 0,
      totalGastado: i === 29 ? 100 : 10,
      bloqueado: false,
      aceptaMarketing: i % 2 === 0,
      createdAt: '2026-11-01T10:00:00Z',
    }));
    mockFetchApi.mockResolvedValue(muchosClientes);

    render(<AdminClientesPage />);

    // Primer tramo: 25 visibles, cliente 26 y 30 aún no renderizados
    expect(await screen.findByText('Cliente Número 01')).toBeTruthy();
    expect(screen.getByText('Cliente Número 25')).toBeTruthy();
    expect(screen.queryByText('Cliente Número 26')).toBeNull();
    expect(screen.queryByText('Cliente Número 30')).toBeNull();
    expect(screen.getByText('Mostrando 25 de 30 clientes')).toBeTruthy();
    expect(screen.getByText('Todos (30)')).toBeTruthy();

    // Búsqueda opera sobre el total (encuentra al cliente #30 aunque no se haya expandido)
    const searchInput = screen.getByPlaceholderText(/Buscar por nombre, WhatsApp o email/i);
    fireEvent.change(searchInput, { target: { value: 'ultimo@test.local' } });
    expect(screen.getByText('Cliente Número 30')).toBeTruthy();
    expect(screen.queryByText('Cliente Número 01')).toBeNull();

    fireEvent.change(searchInput, { target: { value: '' } });
    expect(screen.queryByText('Cliente Número 30')).toBeNull();

    // Filtro opera sobre el total (encuentra al cliente #29 con strikes)
    fireEvent.click(screen.getByRole('button', { name: /Con ausencias \(1\)/i }));
    expect(screen.getByText('Cliente Número 29')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Todos \(30\)/i }));

    // Al pulsar "Mostrar más" se cargan los clientes restantes
    const mostrarMasBtn = screen.getByRole('button', { name: /Mostrar más/i });
    fireEvent.click(mostrarMasBtn);

    expect(screen.getByText('Cliente Número 26')).toBeTruthy();
    expect(screen.getByText('Cliente Número 30')).toBeTruthy();
    expect(screen.getByText('Mostrando 30 de 30 clientes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Mostrar más/i })).toBeNull();
  });

  it('tocar la tarjeta en móvil abre el perfil del cliente sin romper otros botones', async () => {
    render(<AdminClientesPage />);

    expect(await screen.findByText('Carlos Mendoza')).toBeTruthy();

    // Tocar un botón interno (Ley 81) llama a PATCH sin navegar al perfil
    mockFetchApi.mockResolvedValueOnce({ ...sampleClientes[0], aceptaMarketing: false });
    fireEvent.click(screen.getByText('AUTORIZADO'));
    await waitFor(() => {
      expect(mockFetchApi).toHaveBeenCalledWith(
        '/clientes/c1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
    expect(mockPush).not.toHaveBeenCalled();

    // Tocar un área no interactiva de la tarjeta sí abre el perfil
    fireEvent.click(screen.getByText('$120.00'));
    expect(mockPush).toHaveBeenCalledWith('/qa-test/admin/clientes/c1');
  });

  it('oculta acciones de escritura para rol empleado (registrar, bloquear, toggle Ley 81) pero permite ver la ficha', async () => {
    mockCurrentUser = { id: 'emp-1', nombreCompleto: 'Barbero QA', rol: 'empleado' };

    render(<AdminClientesPage />);

    expect(await screen.findByText('Carlos Mendoza')).toBeTruthy();

    expect(screen.queryByRole('button', { name: /Registrar nuevo cliente/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Bloquear a Carlos Mendoza/i })).toBeNull();

    // Ley 81 es solo badge informativo, no dispara PATCH al hacer clic
    fireEvent.click(screen.getByText('AUTORIZADO'));
    expect(mockFetchApi).toHaveBeenCalledTimes(1); // Solo el GET /clientes inicial

    // Puede abrir la ficha del cliente
    fireEvent.click(screen.getByRole('button', { name: /Ver ficha de Carlos Mendoza/i }));
    expect(mockPush).toHaveBeenCalledWith('/qa-test/admin/clientes/c1');
  });

  it('valida el teléfono con la regla de reserva pública al registrar un cliente', async () => {
    render(<AdminClientesPage />);

    expect(await screen.findByText('Carlos Mendoza')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Registrar nuevo cliente/i }));

    const inputTel = await screen.findByPlaceholderText('+50766001122');
    fireEvent.change(inputTel, { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar cliente/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Verifica el número ingresado');
    expect(mockFetchApi).not.toHaveBeenCalledWith('/clientes', expect.anything());

    mockFetchApi.mockResolvedValueOnce({ id: 'nuevo-1' });
    fireEvent.change(inputTel, { target: { value: ' 61234567 ' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar cliente/i }));

    await waitFor(() => {
      expect(mockFetchApi).toHaveBeenCalledWith('/clientes', {
        method: 'POST',
        body: expect.stringContaining('"telefonoWhatsapp":"+50761234567"'),
      });
    });
  });

  it('filtra localmente por dígitos equivalentes y construye enlaces wa.me con 507 para datos antiguos locales', async () => {
    mockFetchApi.mockResolvedValueOnce([
      {
        ...sampleClientes[0],
        id: 'c-legacy',
        nombreCompleto: 'Pedro Local',
        telefonoWhatsapp: '6555-1234',
      },
      sampleClientes[1],
    ]);

    render(<AdminClientesPage />);
    expect(await screen.findByText('Pedro Local')).toBeTruthy();

    const waLink = screen.getByRole('link', { name: /6555-1234/i });
    expect(waLink.getAttribute('href')).toBe('https://wa.me/50765551234');

    const searchInput = screen.getByPlaceholderText(/Buscar por nombre, WhatsApp o email/i);
    fireEvent.change(searchInput, { target: { value: '+50765551234' } });
    expect(screen.getByText('Pedro Local')).toBeTruthy();
    expect(screen.queryByText('Luis Gómez')).toBeNull();

    fireEvent.change(searchInput, { target: { value: '6000-2222' } });
    expect(screen.getByText('Luis Gómez')).toBeTruthy();
    expect(screen.queryByText('Pedro Local')).toBeNull();
  });

  it('filtra clientes localmente sin distinguir tildes, ñ ni mayúsculas', async () => {
    mockFetchApi.mockResolvedValueOnce([
      {
        ...sampleClientes[0],
        id: 'c-tildes',
        nombreCompleto: 'José Ñandú Peña',
        emailFacturacion: 'jose.pena@test.local',
      },
      sampleClientes[1],
    ]);

    render(<AdminClientesPage />);
    expect(await screen.findByText('José Ñandú Peña')).toBeTruthy();

    const searchInput = screen.getByPlaceholderText(/Buscar por nombre, WhatsApp o email/i);
    fireEvent.change(searchInput, { target: { value: 'jose nandu' } });
    expect(screen.getByText('José Ñandú Peña')).toBeTruthy();
    expect(screen.queryByText('Luis Gómez')).toBeNull();

    fireEvent.change(searchInput, { target: { value: 'GOMEZ' } });
    expect(screen.getByText('Luis Gómez')).toBeTruthy();
    expect(screen.queryByText('José Ñandú Peña')).toBeNull();
  });
});
