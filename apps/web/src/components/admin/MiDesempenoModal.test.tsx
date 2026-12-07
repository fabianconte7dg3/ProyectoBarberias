import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MiDesempenoModal } from './MiDesempenoModal';
import { fetchApi } from '@/lib/api';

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

  it('al reabrir muestra estado de carga en vez de cifras viejas', async () => {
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

    const { rerender } = render(<MiDesempenoModal isOpen={true} onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.queryByText('Hola, Mateo Silva')).not.toBeNull();
      expect(screen.queryByText('$420.00')).not.toBeNull();
    });

    // Cerrar el modal
    rerender(<MiDesempenoModal isOpen={false} onClose={() => {}} />);

    // Reabrir con petición pendiente: debe mostrar carga y NO las cifras viejas ($420.00)
    mockedFetchApi.mockImplementationOnce(() => new Promise(() => {}));
    rerender(<MiDesempenoModal isOpen={true} onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.queryByText(/Cargando tus comisiones y producción/i)).not.toBeNull();
    });
    expect(screen.queryByText('$420.00')).toBeNull();
    expect(screen.queryByText('Hola, Mateo Silva')).toBeNull();
  });
});
