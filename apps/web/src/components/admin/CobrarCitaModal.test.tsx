import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { CobrarCitaModal } from './CobrarCitaModal';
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
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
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

  it('renderiza dentro de Dialog con hoja inferior móvil, inputs blancos y botón de cobro en footer fijo', async () => {
    mockedFetchApi.mockResolvedValueOnce([
      { id: 'prod-1', nombre: 'Shampoo Medicado', precioVenta: 12.5, stockActual: 4, activo: true },
    ]);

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

    const dialog = await screen.findByRole('dialog');
    expect(dialog.className).toContain('rounded-t-2xl');
    expect(dialog.className).toContain('overflow-hidden');

    const body = dialog.querySelector('[data-slot="dialog-body"]');
    const footer = dialog.querySelector('[data-slot="dialog-footer"]');
    expect(body?.className).toContain('overflow-y-auto');
    expect(footer?.className).toContain('shrink-0');

    const inputEfectivo = screen.getByPlaceholderText('Ej. 10.00') as HTMLInputElement;
    expect(inputEfectivo.className).toContain('bg-card');

    // Añadir un producto actualiza el total en el botón principal del footer
    const selectProducto = await screen.findByLabelText('Añadir producto adicional');
    fireEvent.change(selectProducto, { target: { value: 'prod-1' } });

    expect(screen.getByRole('button', { name: 'Confirmar cobro ($22.50)' })).toBeTruthy();

    // Si intenta cobrar en efectivo con monto insuficiente muestra Alert inline (sin alert nativo)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($22.50)' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('El efectivo ingresado es menor al total del cobro');
  });

  it('muestra el nombre de la mascota y habilita la nota clínica cuando la cita tiene pacienteId y es del profesional asignado', async () => {
    useAdminStore.setState({
      user: { id: 'emp-1', nombreCompleto: 'Dr. Ruiz', rol: 'empleado' },
      tenantSlug: 'vet-demo',
      impersonation: null,
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={{
            ...citaDemo,
            pacienteId: 'pac-1',
            pacienteNombre: 'Firulais',
          }}
          isOpen={true}
          onClose={() => {}}
          onSuccess={() => {}}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    expect(screen.getByText('Mascota')).toBeTruthy();
    expect(screen.getByText('Firulais')).toBeTruthy();
    expect(screen.getByText(/Nota clínica — Firulais/i)).toBeTruthy();
  });
});
