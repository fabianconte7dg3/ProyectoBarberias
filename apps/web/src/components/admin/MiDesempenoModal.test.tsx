import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MiDesempenoModal } from './MiDesempenoModal';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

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

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

describe('MiDesempenoModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('al reabrir muestra estado de carga en vez de cifras viejas y adapta terminología de servicio', async () => {
    mockedFetchApi.mockResolvedValueOnce({
      empleadoId: 'emp-1',
      nombreCompleto: 'Mateo Silva',
      porcentajeComision: 50,
      porcentajeComisionProducto: 10,
      rangoFechas: { desde: '2026-11-07', hasta: '2026-12-07' },
      totalCitas: 12,
      totalFacturado: 420,
      comisionServicios: 200,
      comisionProductos: 10,
      comisionTotal: 210,
      propinaTotal: 35,
      resumenDiario: [],
    });

    const { rerender } = render(
      <TenantProvider tenant={tenantVet}>
        <MiDesempenoModal isOpen={true} onClose={() => {}} />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Hola, Mateo Silva')).not.toBeNull();
      expect(screen.queryByText('$420.00')).not.toBeNull();
    });
    expect(screen.queryByText(/tus consultas, comisiones y propinas/i)).not.toBeNull();
    expect(screen.queryByText('50% Consulta')).not.toBeNull();

    // Cerrar el modal
    rerender(
      <TenantProvider tenant={tenantVet}>
        <MiDesempenoModal isOpen={false} onClose={() => {}} />
      </TenantProvider>,
    );

    // Reabrir con petición pendiente: debe mostrar carga y NO las cifras viejas ($420.00)
    mockedFetchApi.mockImplementationOnce(() => new Promise(() => {}));
    rerender(
      <TenantProvider tenant={tenantVet}>
        <MiDesempenoModal isOpen={true} onClose={() => {}} />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Cargando tus comisiones y producción/i)).not.toBeNull();
    });
    expect(screen.queryByText('$420.00')).toBeNull();
    expect(screen.queryByText('Hola, Mateo Silva')).toBeNull();
  });
});
