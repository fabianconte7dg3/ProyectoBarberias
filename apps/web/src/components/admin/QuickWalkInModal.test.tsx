import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { QuickWalkInModal, MAX_ACOMPANANTES_POR_GRUPO } from './QuickWalkInModal';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

const tenantDemo: TenantPublica = {
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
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

describe('QuickWalkInModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
    mockedFetchApi.mockResolvedValue([
      { id: 'srv-1', nombre: 'Corte', duracionMinutos: 30, precioBase: 15, activo: true },
    ]);
  });

  afterEach(() => {
    cleanup();
  });

  it('limita la cantidad de acompañantes a MAX_ACOMPANANTES_POR_GRUPO (coherente con @ArrayMaxSize(10))', async () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Carlos' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const addButton = screen.getByRole('button', { name: /\+ Agregar acompañante/i });
    for (let i = 0; i < MAX_ACOMPANANTES_POR_GRUPO; i++) {
      fireEvent.click(addButton);
    }

    expect(addButton.hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByText(/^Acompañante \d+$/)).toHaveLength(MAX_ACOMPANANTES_POR_GRUPO);
  });
});
