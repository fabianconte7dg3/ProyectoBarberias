import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import ConfirmarReservaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useBookingStore } from '@/lib/store';
import { ApiError, fetchPublic } from '@/lib/api';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, back: vi.fn() }),
  useParams: () => ({ tenantSlug: 'veterinaria-piloto' }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchPublic: vi.fn(),
  };
});

const mockedFetchPublic = vi.mocked(fetchPublic);

const tenantVet: TenantPublica = {
  nombreComercial: 'Vet Piloto',
  slug: 'veterinaria-piloto',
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

const tenantVetConEspecie: TenantPublica = {
  ...tenantVet,
  configCamposPersonalizados: [
    {
      entidad: 'paciente',
      clave: 'especie',
      etiqueta: 'Especie',
      tipo: 'texto',
      requerido: true,
    },
  ],
};

const tenantClinica: TenantPublica = {
  ...tenantVet,
  nombreComercial: 'Clínica Central',
  slug: 'clinica-central',
  industria: 'clinica_medica',
  terminologiaEmpleado: 'Doctor',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Paciente',
};

const tenantBarberia: TenantPublica = {
  ...tenantVet,
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
};

describe('ConfirmarReservaPage - validación de motivo, mascota/paciente y envío público', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    mockedFetchPublic.mockReset();
    useBookingStore.setState({
      servicioId: 'srv-1',
      comboId: undefined,
      empleadoId: 'emp-1',
      itemNombre: 'Consulta',
      itemPrecio: '25.00',
      duracionMinutos: 30,
      empleadoNombre: 'Dr. Vet',
      fecha: '2099-06-15',
      hora: '10:00',
      ultimaReserva: undefined,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('limita motivo a 2000 caracteres y muestra error si se excede o queda vacío al salir', () => {
    render(
      <TenantProvider tenant={tenantVet}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    const textarea = screen.getByLabelText(/Motivo de la visita/i) as HTMLTextAreaElement;
    expect(textarea.maxLength).toBe(2000);

    fireEvent.blur(textarea);
    expect(screen.getByText(/Indica el motivo de la visita/i)).toBeTruthy();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(2001) } });
    expect(screen.getByText(/no puede superar los 2000 caracteres/i)).toBeTruthy();
  });

  it('veterinaria: pide nombre de mascota obligatorio y especie si está configurada, los envía en el POST y muestra nombre en éxito', async () => {
    mockedFetchPublic
      .mockResolvedValueOnce([
        { id: 'emp-1', nombreCompleto: 'Dr. Vet', rol: 'empleado', recibeReservas: true },
      ])
      .mockResolvedValueOnce({ id: 'cli-1' })
      .mockResolvedValueOnce({ id: 'cita-1', estado: 'programada' });

    render(
      <TenantProvider tenant={tenantVetConEspecie}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    const mascotaInput = screen.getByLabelText(/Nombre de la mascota/i) as HTMLInputElement;
    const especieInput = screen.getByLabelText(/Especie/i) as HTMLInputElement;
    expect(mascotaInput.maxLength).toBe(100);
    expect(especieInput.maxLength).toBe(60);

    fireEvent.blur(mascotaInput);
    expect(screen.getByText(/Indica el nombre de la mascota/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Ana López' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '61234567' },
    });
    fireEvent.change(mascotaInput, { target: { value: '  Firulais  ' } });
    fireEvent.change(screen.getByLabelText(/Motivo de la visita/i), {
      target: { value: 'Vacunación anual' },
    });

    // Sin especie requerida aún no permite confirmar
    const btnConfirmar = screen.getAllByRole('button', { name: /Confirmar reserva/i })[0] as HTMLButtonElement;
    expect(btnConfirmar.disabled).toBe(true);

    fireEvent.change(especieInput, { target: { value: 'Perro' } });
    expect(btnConfirmar.disabled).toBe(false);

    fireEvent.click(btnConfirmar);

    await waitFor(() => {
      expect(mockedFetchPublic).toHaveBeenCalledWith(
        '/citas/publica',
        expect.objectContaining({
          method: 'POST',
          body: expect.any(String),
        }),
      );
    });

    const citaCall = mockedFetchPublic.mock.calls.find((c) => c[0] === '/citas/publica');
    const payload = JSON.parse(String((citaCall?.[1] as RequestInit).body));
    expect(payload.pacienteNombre).toBe('Firulais');
    expect(payload.pacienteEspecie).toBe('Perro');

    expect(await screen.findByText(/¡Reserva confirmada!/i)).toBeTruthy();
    expect(screen.getByText('Firulais')).toBeTruthy();
    expect(screen.getByText('lunes 15 de junio')).toBeTruthy();
    expect(screen.getByText('10:00 AM')).toBeTruthy();
    expect(screen.getByText('Consulta', { selector: 'p.truncate' })).toBeTruthy();
    expect(screen.getByText('Dr. Vet')).toBeTruthy();
  });

  it('veterinaria sin especie en configCamposPersonalizados no muestra campo especie', () => {
    render(
      <TenantProvider tenant={tenantVet}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    expect(screen.getByLabelText(/Nombre de la mascota/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Especie/i)).toBeNull();
  });

  it('clínica médica ofrece switch opcional "La cita es para otra persona" con nombre y permite reservar sin activarlo', async () => {
    mockedFetchPublic
      .mockResolvedValueOnce([
        { id: 'emp-1', nombreCompleto: 'Dr. Vet', rol: 'empleado', recibeReservas: true },
      ])
      .mockResolvedValueOnce({ id: 'cli-med-1' })
      .mockResolvedValueOnce({ id: 'cita-med-1', estado: 'programada' });

    render(
      <TenantProvider tenant={tenantClinica}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    const switchEl = screen.getByRole('switch', { name: /La cita es para otra persona/i });
    expect(screen.queryByLabelText(/Nombre del paciente/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Carlos Ruiz' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '61234567' },
    });
    fireEvent.change(screen.getByLabelText(/Motivo de la visita/i), {
      target: { value: 'Control médico' },
    });

    const btnConfirmar = screen.getAllByRole('button', { name: /Confirmar reserva/i })[0] as HTMLButtonElement;
    expect(btnConfirmar.disabled).toBe(false);

    // Al activar el switch pide el nombre del paciente y se vuelve obligatorio
    fireEvent.click(switchEl);
    const pacienteInput = screen.getByLabelText(/Nombre del paciente/i);
    expect(btnConfirmar.disabled).toBe(true);

    fireEvent.change(pacienteInput, { target: { value: 'Sofía Ruiz' } });
    expect(btnConfirmar.disabled).toBe(false);

    fireEvent.click(btnConfirmar);

    await waitFor(() => {
      expect(mockedFetchPublic).toHaveBeenCalledWith('/citas/publica', expect.anything());
    });
    const citaCall = mockedFetchPublic.mock.calls.find((c) => c[0] === '/citas/publica');
    const payload = JSON.parse(String((citaCall?.[1] as RequestInit).body));
    expect(payload.pacienteNombre).toBe('Sofía Ruiz');
  });

  it('barbería no muestra campos de mascota ni de otra persona', () => {
    render(
      <TenantProvider tenant={tenantBarberia}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    expect(screen.queryByLabelText(/Nombre de la mascota/i)).toBeNull();
    expect(screen.queryByLabelText(/Especie/i)).toBeNull();
    expect(screen.queryByRole('switch', { name: /La cita es para otra persona/i })).toBeNull();
    expect(screen.queryByLabelText(/Motivo de la visita/i)).toBeNull();
  });

  it('si el profesional elegido ya no recibe reservas al confirmar, no crea cliente ni cita, limpia selección y permite volver a elegir', async () => {
    mockedFetchPublic.mockResolvedValueOnce([
      { id: 'emp-1', nombreCompleto: 'Dr. Vet', rol: 'empleado', recibeReservas: false },
    ]);

    render(
      <TenantProvider tenant={tenantBarberia}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Luis Pérez' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '61234567' },
    });

    const btnConfirmar = screen.getAllByRole('button', { name: /Confirmar reserva/i })[0] as HTMLButtonElement;
    fireEvent.click(btnConfirmar);

    expect(await screen.findByText(/Dr\. Vet no recibe reservas en línea/i)).toBeTruthy();
    expect(mockedFetchPublic).toHaveBeenCalledTimes(1);
    expect(mockedFetchPublic).toHaveBeenCalledWith('/auth/staff/veterinaria-piloto');
    expect(mockedFetchPublic).not.toHaveBeenCalledWith('/clientes/publico', expect.anything());
    expect(mockedFetchPublic).not.toHaveBeenCalledWith('/citas/publica', expect.anything());

    expect(useBookingStore.getState().empleadoId).toBeUndefined();
    expect(useBookingStore.getState().empleadoNombre).toBeUndefined();
    expect(useBookingStore.getState().fecha).toBeUndefined();
    expect(useBookingStore.getState().hora).toBeUndefined();
    expect(replaceMock).not.toHaveBeenCalled();

    const btnVolver = screen.getByRole('button', { name: /Cambiar de barbero/i });
    fireEvent.click(btnVolver);
    expect(replaceMock).toHaveBeenCalledWith('/veterinaria-piloto/reservar');
  });

  it('si falla por red la verificación de staff al confirmar, continúa con el envío normal al servidor', async () => {
    mockedFetchPublic
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ id: 'cli-net-1' })
      .mockResolvedValueOnce({ id: 'cita-net-1', estado: 'programada' });

    render(
      <TenantProvider tenant={tenantBarberia}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Luis Pérez' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '61234567' },
    });

    const btnConfirmar = screen.getAllByRole('button', { name: /Confirmar reserva/i })[0] as HTMLButtonElement;
    fireEvent.click(btnConfirmar);

    await waitFor(() => {
      expect(mockedFetchPublic).toHaveBeenCalledWith('/citas/publica', expect.anything());
    });
    expect(mockedFetchPublic).toHaveBeenCalledWith('/clientes/publico', expect.anything());
    expect(await screen.findByText(/¡Reserva confirmada!/i)).toBeTruthy();
  });

  it('cuando el servidor rechaza la reserva muestra el aviso con role="alert" y hace scrollIntoView para que sea visible en móvil', async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    mockedFetchPublic
      .mockResolvedValueOnce([
        { id: 'emp-1', nombreCompleto: 'Dr. Vet', rol: 'empleado', recibeReservas: true },
      ])
      .mockResolvedValueOnce({ id: 'cli-1' })
      .mockRejectedValueOnce(new ApiError('Ya tienes una reserva pendiente', 409));

    render(
      <TenantProvider tenant={tenantBarberia}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Luis Pérez' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '61234567' },
    });

    const btnConfirmar = screen.getAllByRole('button', { name: /Confirmar reserva/i })[0] as HTMLButtonElement;
    fireEvent.click(btnConfirmar);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Ya tienes una reserva pendiente');
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalled());
  });

  it('con «Cualquiera» muestra en la confirmación a quien asignó el servidor', async () => {
    useBookingStore.setState({ empleadoId: null, empleadoNombre: null, itemNombre: 'Corte' });
    mockedFetchPublic.mockImplementation(async (path: string) => {
      if (path === '/clientes/publico') return { id: 'cli-1' };
      if (path === '/citas/publica') return { id: 'cita-1', empleadoId: 'emp-2' };
      return [{ id: 'emp-2', nombreCompleto: 'Pedro Asignado', rol: 'empleado' }];
    });

    render(
      <TenantProvider tenant={tenantBarberia}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Nombre y apellido/i), {
      target: { value: 'Ana López' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), { target: { value: '61234567' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Confirmar reserva/i })[0]);

    expect(await screen.findByText('Pedro Asignado')).toBeTruthy();
    expect(screen.getByText('Corte')).toBeTruthy();
  });
});

