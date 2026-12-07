import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { CobrarCitaModal } from './CobrarCitaModal';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';
import type { CitaAgenda } from './CitaCard';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

const tenantDemo: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  telefonoNegocio: '61234567',
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

const citaDemo: CitaAgenda = {
  id: 'cita-1',
  clienteId: 'cli-1',
  clienteNombre: 'Ana López',
  clienteTelefono: '60001111',
  empleadoId: 'emp-1',
  empleadoNombre: 'Dr. Ruiz',
  servicioId: 'srv-1',
  servicioNombre: 'Consulta General',
  servicioDuracion: 30,
  servicioPrecio: 10,
  inicioEstimado: '2026-12-07T10:00:00',
  finEstimado: '2026-12-07T10:30:00',
  estado: 'en_curso',
  origen: 'web_cliente',
};

describe('CobrarCitaModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
    mockedFetchApi.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  it('usa placeholder claro en Efectivo Recibido y bloquea negativos (min=0)', async () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={citaDemo}
          isOpen={true}
          onClose={() => {}}
          onSuccess={() => {}}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    const inputEfectivo = screen.getByPlaceholderText('Ej. 10.00') as HTMLInputElement;
    expect(inputEfectivo.getAttribute('min')).toBe('0');

    fireEvent.change(inputEfectivo, { target: { value: '-5' } });
    expect(inputEfectivo.value).toBe('');

    const inputPropina = screen.getByDisplayValue('0') as HTMLInputElement;
    expect(inputPropina.getAttribute('min')).toBe('0');
    fireEvent.change(inputPropina, { target: { value: '-2' } });
    expect(inputPropina.value).toBe('0');
  });
});
