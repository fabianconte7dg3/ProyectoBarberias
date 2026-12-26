import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { CobrarCitaMovil } from './CobrarCitaMovil';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';
import { useAdminStore } from '@/lib/adminStore';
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
  servicioPrecio: 25,
  inicioEstimado: '2026-12-26T10:30:00',
  finEstimado: '2026-12-26T11:00:00',
  estado: 'en_curso',
  origen: 'web_cliente',
  pacienteId: 'pac-1',
  pacienteNombre: 'Firulais',
};

describe('CobrarCitaMovil', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
    mockedFetchApi.mockResolvedValue([]);
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra total en centavos, chips de propina (Sin, $1, $2, $5, Otra) y actualiza el botón fijo Cobrar $X · método', async () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaMovil
          cita={{ ...citaDemo, servicioPrecio: 10.1 }}
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    expect(screen.getByRole('button', { name: 'Cobrar $10.10 · Efectivo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '$2' }));
    expect(screen.getByRole('button', { name: 'Cobrar $12.10 · Efectivo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Otra' }));
    fireEvent.change(screen.getByLabelText('Otra propina'), { target: { value: '2.30' } });
    expect(screen.getByRole('button', { name: 'Cobrar $12.40 · Efectivo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sin' }));
    expect(screen.getByRole('button', { name: 'Cobrar $10.10 · Efectivo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Yappy' }));
    expect(
      screen.getByText('Comprueba en tu Yappy que el pago llegó antes de confirmar.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cobrar $10.10 · Yappy' })).toBeTruthy();
  });

  it('en Efectivo calcula Exacto al cambiar propina/producto, calcula vuelto y envía el total exacto', async () => {
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'prod-1', nombre: 'Collar', precioVenta: 5.5, stockActual: 3, activo: true },
    ]);
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaMovil
          cita={citaDemo}
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    const selectProducto = await screen.findByLabelText('Añadir producto adicional');
    fireEvent.change(selectProducto, { target: { value: 'prod-1' } }); // 25 + 5.50 = 30.50
    fireEvent.click(screen.getByRole('button', { name: '$1' })); // 31.50

    // Con Exacto seleccionado, el efectivo iguala $31.50 automáticamente y el vuelto es $0.00
    expect(screen.getByRole('button', { name: 'Cobrar $31.50 · Efectivo' })).toBeTruthy();

    // Si elige $40 en Efectivo, vuelto = 40.00 - 31.50 = $8.50
    fireEvent.click(screen.getByRole('button', { name: '$40' }));
    expect(screen.getByText('$8.50')).toBeTruthy();

    mockedFetchApi.mockResolvedValueOnce({ id: 'tx-movil-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Cobrar $31.50 · Efectivo' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/cita-1/cobrar', expect.anything());
    });

    const postCall = mockedFetchApi.mock.calls.find((c) => c[0].includes('/cobrar'));
    const body = JSON.parse((postCall?.[1] as RequestInit).body as string);
    expect(body.metodoPago).toBe('efectivo');
    expect(body.montoEfectivoIngresado).toBe(40);
    expect(body.propinaEmpleado).toBe(1);
    expect(body.productosAdicionales).toEqual([{ productoId: 'prod-1', cantidad: 1 }]);
  });

  it('en Mixto muestra mensaje visible explicativo si la parte en efectivo cubre todo el total y deshabilita el cobro', async () => {
    const onSuccess = vi.fn();
    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaMovil
          cita={citaDemo} // $25.00
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mixto' }));

    // Exacto no debe mostrarse en Mixto
    expect(screen.queryByRole('button', { name: 'Exacto' })).toBeNull();

    const submitBtn = screen.getByRole('button', {
      name: 'Cobrar $25.00 · Mixto',
    }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    // Si elige $30 (mayor al total de $25.00), debe mostrar aviso visible explicando por qué no se puede cobrar en Mixto
    fireEvent.click(screen.getByRole('button', { name: '$30' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('ya cubre todo el total');
    expect(alert.textContent).toContain('Cambia el método a Efectivo');
    expect(submitBtn.disabled).toBe(true);

    // Si escribe un monto igual al total ($25.00), también muestra la explicación
    fireEvent.click(screen.getByRole('button', { name: 'Otro' }));
    const inputParte = screen.getByLabelText('Parte pagada en efectivo');
    fireEvent.change(inputParte, { target: { value: '25.00' } });
    expect((await screen.findByRole('alert')).textContent).toContain('ya cubre todo el total');
    expect(submitBtn.disabled).toBe(true);

    // Si escribe una parte válida ($10.00), desaparece el aviso y se habilita el cobro
    fireEvent.change(inputParte, { target: { value: '10.00' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('$15.00')).toBeTruthy();
    expect(submitBtn.disabled).toBe(false);

    mockedFetchApi.mockResolvedValueOnce({ id: 'tx-mix-movil' });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/cita-1/cobrar', expect.anything());
    });
    const postCall = mockedFetchApi.mock.calls.find((c) => c[0].includes('/cobrar'));
    const body = JSON.parse((postCall?.[1] as RequestInit).body as string);
    expect(body.metodoPago).toBe('mixto');
    expect(body.montoEfectivoIngresado).toBe(10);
  });
});
