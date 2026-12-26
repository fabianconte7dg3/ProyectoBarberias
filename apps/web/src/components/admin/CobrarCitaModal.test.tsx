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

    const inputPropina = screen.getByPlaceholderText('0') as HTMLInputElement;
    expect(inputPropina.value).toBe('');
    expect(inputPropina.getAttribute('min')).toBe('0');
    fireEvent.change(inputPropina, { target: { value: '-2' } });
    expect(inputPropina.value).toBe('');
  });

  it('la propina empieza vacía (placeholder 0), no suma al total y se envía como 0', async () => {
    mockedFetchApi.mockResolvedValueOnce({ id: 'tx-1' });
    const onSuccess = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal cita={citaDemo} isOpen={true} onClose={() => {}} onSuccess={onSuccess} />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    const inputPropina = screen.getByPlaceholderText('0') as HTMLInputElement;
    expect(inputPropina.value).toBe('');
    expect(screen.getByText('Propina')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar cobro ($10.00)' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Efectivo recibido/i), { target: { value: '10.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($10.00)' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/cita-1/cobrar', expect.anything());
    });
    const postCall = mockedFetchApi.mock.calls.find((c) => c[0].includes('/cobrar'));
    const body = JSON.parse((postCall?.[1] as RequestInit).body as string);
    expect(body.propinaEmpleado).toBe(0);
    expect(body.montoEfectivoIngresado).toBe(10);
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

  it('no vuelve a pedir la nota clínica si la cita ya tiene consulta', async () => {
    useAdminStore.setState({
      user: { id: 'emp-1', nombreCompleto: 'Dr. Ruiz', rol: 'empleado' },
      tenantSlug: 'vet-demo',
      impersonation: null,
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={{ ...citaDemo, pacienteId: 'pac-1', pacienteNombre: 'Firulais', tieneConsulta: true }}
          isOpen={true}
          onClose={() => {}}
          onSuccess={() => {}}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });
    expect(screen.queryByText(/Nota clínica/i)).toBeNull();
    expect(screen.queryByLabelText('Diagnóstico')).toBeNull();
  });

  it('ubica Propina antes de Efectivo recibido, suma propina al total y vuelto en centavos, y exige efectivo suficiente (incluido cobro grupal)', async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={{ ...citaDemo, grupoReservaId: 'grp-1', servicioPrecio: 10.1 }}
          citasDelGrupo={[
            { ...citaDemo, id: 'cita-1', grupoReservaId: 'grp-1', servicioPrecio: 10.1 },
            { ...citaDemo, id: 'cita-2', grupoReservaId: 'grp-1', empleadoNombre: 'Dra. Ana', servicioPrecio: 5.2 },
          ]}
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    const inputPropina = screen.getByLabelText(/Propina para el grupo/i) as HTMLInputElement;
    const inputEfectivo = screen.getByLabelText(/Efectivo recibido/i) as HTMLInputElement;

    // Propina debe aparecer ANTES de Efectivo recibido en el DOM
    expect(
      inputPropina.compareDocumentPosition(inputEfectivo) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Servicios = 10.10 + 5.20 = 15.30; Propina = 2.30 -> Total = 17.60
    fireEvent.change(inputPropina, { target: { value: '2.30' } });

    expect(screen.getByText('$15.30')).toBeTruthy();
    expect(screen.getByText('$2.30')).toBeTruthy();
    expect(screen.getByText('$17.60')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar cobro ($17.60)' })).toBeTruthy();
    expect(inputEfectivo.getAttribute('placeholder')).toBe('Ej. 17.60');

    // Efectivo 16.00 cubre 15.30 pero NO 17.60 -> vuelto $0.00 y rechaza cobro
    fireEvent.change(inputEfectivo, { target: { value: '16.00' } });
    expect(screen.getByText('$0.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($17.60)' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('El efectivo ingresado es menor al total del cobro');

    // Efectivo 20.00 -> vuelto = 20.00 - 17.60 = 2.40 y envía propina aparte
    fireEvent.change(inputEfectivo, { target: { value: '20.00' } });
    expect(screen.getByText('$2.40')).toBeTruthy();

    mockedFetchApi.mockResolvedValueOnce({ id: 'tx-grupo' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($17.60)' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/citas/grupo/grp-1/cobrar',
        expect.anything(),
      );
    });

    const postCall = mockedFetchApi.mock.calls.find((c) => c[0].includes('/cobrar'));
    const body = JSON.parse((postCall?.[1] as RequestInit).body as string);
    expect(body.montoEfectivoIngresado).toBe(20);
    expect(body.propinaEmpleado).toBe(2.3);
  });

  it('en cobro mixto muestra parte en efectivo y restante por otro medio sin vuelto, valida 0 < efectivo < total + propina y envía montoEfectivoIngresado', async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={citaDemo} // servicioPrecio: 10
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
    });

    fireEvent.click(screen.getByRole('button', { name: /Mixto/i }));

    expect(screen.queryByText(/Vuelto \/ Cambio/i)).toBeNull();
    expect(screen.getByText(/Restante por otro medio/i)).toBeTruthy();

    const inputPropina = screen.getByPlaceholderText('0') as HTMLInputElement;
    fireEvent.change(inputPropina, { target: { value: '2.00' } }); // total + propina = 12.00

    const inputParteEfectivo = screen.getByLabelText(/Parte pagada en efectivo/i) as HTMLInputElement;

    // 0 -> rechazado
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($12.00)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('mayor a $0.00');

    // Igual al total + propina (12.00) -> rechazado
    fireEvent.change(inputParteEfectivo, { target: { value: '12.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($12.00)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('menor al total combinado');

    // Parte válida: $5.00 en efectivo -> restante $7.00 por otro medio, sin vuelto
    fireEvent.change(inputParteEfectivo, { target: { value: '5.00' } });
    expect(screen.getByText('$7.00')).toBeTruthy();

    mockedFetchApi.mockResolvedValueOnce({ id: 'tx-mix' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobro ($12.00)' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/cita-1/cobrar', expect.anything());
    });

    const postCall = mockedFetchApi.mock.calls.find((c) => c[0].includes('/cobrar'));
    const body = JSON.parse((postCall?.[1] as RequestInit).body as string);
    expect(body.metodoPago).toBe('mixto');
    expect(body.montoEfectivoIngresado).toBe(5);
    expect(body.propinaEmpleado).toBe(2);
  });

  it('si la nota falla tras cobrar, avisa, conserva el texto y reintenta sin volver a cobrar', async () => {
    useAdminStore.setState({
      user: { id: 'emp-1', nombreCompleto: 'Dr. Ruiz', rol: 'empleado' },
      tenantSlug: 'vet-demo',
    });
    let intentosNota = 0;
    mockedFetchApi.mockImplementation(async (url: string) => {
      if (url === '/notas-clinicas' && ++intentosNota === 1) throw new Error('Sin conexión');
      return [];
    });
    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <CobrarCitaModal
          cita={{ ...citaDemo, pacienteId: 'pac-1', pacienteNombre: 'Firulais' }}
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Yappy' }));
    fireEvent.change(screen.getByLabelText('Diagnóstico'), { target: { value: 'Otitis leve' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cobro/ }));

    expect(await screen.findByText(/la nota clínica no se guardó/)).toBeTruthy();
    expect((screen.getByLabelText('Diagnóstico') as HTMLTextAreaElement).value).toBe('Otitis leve');
    expect(screen.queryByRole('button', { name: /Confirmar cobro/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar guardar la nota' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const llamadas = mockedFetchApi.mock.calls.map(([url]) => url);
    expect(llamadas.filter((url) => url === '/citas/cita-1/cobrar')).toHaveLength(1);
    expect(llamadas.filter((url) => url === '/notas-clinicas')).toHaveLength(2);
    expect(mockedFetchApi.mock.calls.at(-1)?.[1]?.body).toContain('Otitis leve');
  });

  it('en viewport móvil (< 768px) renderiza la pantalla Cobrar móvil con propinas rápidas y botón Cobrar $X · método', async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      render(
        <TenantProvider tenant={tenantDemo}>
          <CobrarCitaModal cita={citaDemo} isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />
        </TenantProvider>,
      );

      await waitFor(() => {
        expect(mockedFetchApi).toHaveBeenCalledWith('/productos');
      });

      expect(screen.getByRole('button', { name: 'Sin' })).toBeTruthy();
      expect(screen.getByRole('button', { name: '$5' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Cobrar $10.00 · Efectivo' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
