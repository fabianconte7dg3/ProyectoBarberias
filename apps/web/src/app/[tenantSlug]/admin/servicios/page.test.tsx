import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminServiciosPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'qa-test' }),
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

const tenantBarberia: TenantPublica = {
  nombreComercial: 'QA Barber',
  slug: 'qa-test',
  telefonoNegocio: null,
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

const sampleServicios = [
  { id: 'srv-1', nombre: 'Corte clásico', duracionMinutos: 30, precioBase: '15.00', activo: true },
  { id: 'srv-2', nombre: 'Barba completa', duracionMinutos: 20, precioBase: '10.00', activo: true },
  { id: 'srv-3', nombre: 'Ceja', duracionMinutos: 10, precioBase: '5.00', activo: true },
];

const sampleCombos = [
  {
    id: 'cmb-1',
    nombre: 'Corte + Barba',
    precioTotal: '22.00',
    duracionAjustadaMinutos: 45,
    activo: true,
    servicios: [
      { servicioId: 'srv-1', orden: 0, precioAsignado: '14.00', servicio: sampleServicios[0] },
      { servicioId: 'srv-2', orden: 1, precioAsignado: '8.00', servicio: sampleServicios[1] },
    ],
  },
];

describe('AdminServiciosPage (editar combos)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchApi.mockImplementation((endpoint: string) => {
      if (endpoint === '/servicios') return Promise.resolve(sampleServicios);
      if (endpoint === '/combos') return Promise.resolve(sampleCombos);
      return Promise.resolve({});
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('permite editar un combo existente enviando PATCH /combos/:id y limpiando duración ajustada', async () => {
    render(
      <TenantProvider tenant={tenantBarberia}>
        <AdminServiciosPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Corte + Barba')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Editar combo Corte + Barba' }));

    expect(screen.getByText('Editar Combo de Servicios')).toBeTruthy();

    const nombreInput = screen.getByDisplayValue('Corte + Barba');
    const precioInput = screen.getByDisplayValue('22.00');
    const duracionInput = screen.getByDisplayValue('45');

    fireEvent.change(nombreInput, { target: { value: 'Combo Premium' } });
    fireEvent.change(precioInput, { target: { value: '24' } });
    fireEvent.change(duracionInput, { target: { value: '' } });

    // Agregar tercer servicio al combo
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ceja' }));

    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));

    await waitFor(() => {
      expect(mockFetchApi).toHaveBeenCalledWith(
        '/combos/cmb-1',
        expect.objectContaining({
          method: 'PATCH',
        }),
      );
    });

    const patchCall = mockFetchApi.mock.calls.find(
      (call) => call[0] === '/combos/cmb-1' && (call[1] as { method?: string })?.method === 'PATCH',
    );
    expect(patchCall).toBeTruthy();
    const body = JSON.parse((patchCall![1] as { body: string }).body);
    expect(body).toEqual({
      nombre: 'Combo Premium',
      precioTotal: 24,
      duracionAjustadaMinutos: null,
      servicios: [
        { servicioId: 'srv-1', orden: 0, precioAsignado: 14 },
        { servicioId: 'srv-2', orden: 1, precioAsignado: 8 },
        { servicioId: 'srv-3', orden: 2, precioAsignado: 5 },
      ],
    });
  });
});
