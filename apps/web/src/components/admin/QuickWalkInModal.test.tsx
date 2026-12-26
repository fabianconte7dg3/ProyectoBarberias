import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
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
    vi.useRealTimers();
    cleanup();
  });

  it('asigna el barbero cuando la lista de empleados llega después de abrir el modal', async () => {
    const onSuccess = vi.fn();
    const renderModal = (empleados: { id: string; nombreCompleto: string }[]) => (
      <TenantProvider tenant={tenantDemo}>
        <QuickWalkInModal onClose={vi.fn()} onSuccess={onSuccess} empleados={empleados} />
      </TenantProvider>
    );
    const { rerender } = render(renderModal([]));
    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    rerender(renderModal([{ id: 'emp-1', nombreCompleto: 'Carlos' }]));

    await waitFor(() => {
      const select = screen.getByDisplayValue(/Carlos/) as HTMLSelectElement;
      expect(select.value).toBe('emp-1');
    });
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

  it('valida el teléfono con la regla de reserva pública antes de llamar POST /clientes', async () => {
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

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), {
      target: { value: 'Pedro Gómez' },
    });
    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '123' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    expect((await screen.findAllByText(/Verifica el número ingresado/i)).length).toBeGreaterThanOrEqual(1);
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/clientes', expect.anything());

    mockedFetchApi
      .mockResolvedValueOnce({ id: 'cli-nuevo' }) // POST /clientes
      .mockResolvedValueOnce({ id: 'cita-nueva' }); // POST /citas

    fireEvent.change(telInput, { target: { value: ' 61234567 ' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/clientes', {
        method: 'POST',
        body: JSON.stringify({ nombreCompleto: 'Pedro Gómez', telefonoWhatsapp: '+50761234567' }),
      });
    });
  });

  it('si el teléfono corresponde a un cliente ya encontrado (incluso antiguo inválido), reutiliza su id sin llamar POST /clientes ni exigir teléfono válido', async () => {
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

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), {
      target: { value: 'Cliente Antiguo' },
    });

    mockedFetchApi.mockResolvedValueOnce([
      {
        id: 'cli-legacy-1',
        telefonoWhatsapp: '1234',
        nombreCompleto: 'Cliente Antiguo',
        ausenciasStrikes: 1,
        bloqueado: false,
      },
    ]);

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '1234' } });
    fireEvent.blur(telInput);

    expect(await screen.findByText(/1 inasistencia registrada/i)).toBeTruthy();
    expect(screen.queryByText(/Verifica el número ingresado/i)).toBeNull();

    mockedFetchApi.mockResolvedValueOnce({ id: 'cita-reutilizada' });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/citas',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"clienteId":"cli-legacy-1"'),
        }),
      );
    });
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/clientes', expect.anything());
  });

  it('si el teléfono coincide por dígitos con un cliente encontrado en E.164, reutiliza su id sin volver a crearlo', async () => {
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

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), {
      target: { value: 'Ana' },
    });

    mockedFetchApi.mockResolvedValueOnce([
      {
        id: 'cli-e164-1',
        telefonoWhatsapp: '+50761234567',
        nombreCompleto: 'Ana',
        ausenciasStrikes: 0,
        bloqueado: false,
      },
    ]);

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '6123-4567' } });
    fireEvent.blur(telInput);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/clientes?q=6123-4567');
    });

    mockedFetchApi.mockResolvedValueOnce({ id: 'cita-e164' });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/citas',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"clienteId":"cli-e164-1"'),
        }),
      );
    });
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/clientes', expect.anything());
  });
});

const tenantVet: TenantPublica = {
  ...tenantDemo,
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [
    { entidad: 'paciente', clave: 'especie', etiqueta: 'Especie', tipo: 'texto', requerido: true },
  ],
};

describe('QuickWalkInModal (ajustes móvil)', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
    mockedFetchApi.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  function renderModal() {
    return render(
      <TenantProvider tenant={tenantDemo}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Carlos' }]}
        />
      </TenantProvider>,
    );
  }

  it('muestra el prefijo +507 fijo dentro del campo de teléfono sin cambiar el valor escrito', async () => {
    renderModal();
    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567') as HTMLInputElement;
    const campo = telInput.closest('[data-slot="field"]') as HTMLElement;
    expect(campo.textContent).toContain('+507');
    expect(telInput.value).toBe('');

    fireEvent.change(telInput, { target: { value: '6123 4567' } });
    expect(telInput.value).toBe('6123 4567');
  });

  it('desplaza al campo enfocado al centro del diálogo para que no quede tapado por el teclado', async () => {
    const visto: HTMLElement[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      visto.push(this as HTMLElement);
    };
    try {
      renderModal();
      await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

      const servicio = screen.getByLabelText(/^Servicio/) as HTMLSelectElement;
      act(() => servicio.focus());

      expect(visto).toContain(servicio);
      const form = servicio.closest('form') as HTMLFormElement;
      expect(form.className).toContain('overflow-y-auto');
      expect(form.className).toContain('max-h-[calc(90dvh-7rem)]');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe('QuickWalkInModal (veterinaria)', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('cuando el dueño es nuevo pide nombre y especie de la mascota y envía pacienteNombre/pacienteEspecie en POST /citas sin llamar POST /pacientes', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta general', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes' && opts?.method === 'POST') return { id: 'cli-vet-1' };
      if (path === '/citas' && opts?.method === 'POST') return { id: 'cita-vet-1' };
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), { target: { value: 'Luis' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. 6123-4567'), { target: { value: '61234567' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Control anual' },
    });

    // Sin mascota ni nombre: bloquea y muestra error
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    expect(await screen.findByText(/Indica el nombre de la mascota o marca "Sin mascota"/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Firulais' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Perro' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/citas',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"pacienteNombre":"Firulais"'),
        }),
      );
    });

    const citaCall = mockedFetchApi.mock.calls.find((c) => c[0] === '/citas');
    const body = JSON.parse(String((citaCall?.[1] as RequestInit)?.body));
    expect(body.clienteId).toBe('cli-vet-1');
    expect(body.pacienteNombre).toBe('Firulais');
    expect(body.pacienteEspecie).toBe('Perro');
    expect(body.pacienteId).toBeUndefined();
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
  });

  it('permite marcar explícitamente «Sin mascota» cuando el dueño es nuevo o no tiene mascotas', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path.startsWith('/clientes?q=')) {
        return [{ id: 'cli-sin-pac', telefonoWhatsapp: '+50761234567', nombreCompleto: 'Sofía', ausenciasStrikes: 0, bloqueado: false }];
      }
      if (path === '/pacientes?clienteId=cli-sin-pac') return [];
      if (path === '/citas' && opts?.method === 'POST') return { id: 'cita-sin-pac' };
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '61234567' } });
    fireEvent.blur(telInput);

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-sin-pac'));
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Compra de alimento' },
    });

    fireEvent.click(screen.getByRole('switch', { name: /Sin mascota/i }));
    expect(screen.queryByLabelText(/Nombre de la mascota/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas', expect.objectContaining({ method: 'POST' }));
    });

    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
    const citaCall = mockedFetchApi.mock.calls.find((c) => c[0] === '/citas');
    expect(String((citaCall?.[1] as RequestInit)?.body)).not.toContain('pacienteId');
  });

  it('con mascotas existentes permite elegir una o añadir otra mascota nueva via pacienteNombre/pacienteEspecie en POST /citas', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path.startsWith('/clientes?q=')) {
        return [{ id: 'cli-con-pac', telefonoWhatsapp: '+50761234567', nombreCompleto: 'Sofía', ausenciasStrikes: 0, bloqueado: false }];
      }
      if (path === '/pacientes?clienteId=cli-con-pac') {
        return [{ id: 'pac-existente', nombre: 'Michi' }];
      }
      if (path === '/citas' && opts?.method === 'POST') return { id: 'cita-ok' };
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '61234567' } });
    fireEvent.blur(telInput);

    const selectMascota = (await screen.findByLabelText('Mascota')) as HTMLSelectElement;
    expect(screen.getByRole('option', { name: 'Michi' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Sin mascota' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /\+ Añadir otra mascota/i }));
    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Rocky' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Perro' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Vacuna' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas', expect.objectContaining({ method: 'POST' }));
    });

    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
    const citaCall = mockedFetchApi.mock.calls.find((c) => c[0] === '/citas');
    const body = JSON.parse(String((citaCall?.[1] as RequestInit)?.body));
    expect(body.clienteId).toBe('cli-con-pac');
    expect(body.pacienteNombre).toBe('Rocky');
    expect(body.pacienteEspecie).toBe('Perro');
    expect(body.pacienteId).toBeUndefined();
    expect(selectMascota).toBeTruthy();
  });

  it('guarda el cliente resuelto tras POST /clientes (y tras 409 duplicado) para que un reintento no repita POST /clientes', async () => {
    let intentoCita = 0;
    let postClientesCalls = 0;
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes' && opts?.method === 'POST') {
        postClientesCalls += 1;
        return { id: 'cli-retry-1' };
      }
      if (path === '/citas' && opts?.method === 'POST') {
        intentoCita += 1;
        if (intentoCita === 1) throw new Error('Horario ocupado');
        return { id: 'cita-retry-ok' };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), { target: { value: 'Marta' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. 6123-4567'), { target: { value: '61234567' } });
    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Nala' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Gato' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Revisión' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    expect(await screen.findByText(/Horario ocupado/i)).toBeTruthy();
    expect(postClientesCalls).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    await waitFor(() => expect(intentoCita).toBe(2));
    expect(postClientesCalls).toBe(1);
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
  });

  it('cuando POST /clientes devuelve duplicado (409), guarda el cliente encontrado para que un reintento no repita pasos', async () => {
    let intentoCita = 0;
    let postClientesCalls = 0;
    let getClientesCalls = 0;
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes' && opts?.method === 'POST') {
        postClientesCalls += 1;
        throw new Error('Ya existe un cliente con ese teléfono');
      }
      if (path.startsWith('/clientes?q=')) {
        getClientesCalls += 1;
        return [
          {
            id: 'cli-dup-1',
            telefonoWhatsapp: '+50761234567',
            nombreCompleto: 'Marta',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/citas' && opts?.method === 'POST') {
        intentoCita += 1;
        if (intentoCita === 1) throw new Error('Horario ocupado');
        return { id: 'cita-dup-ok' };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), { target: { value: 'Marta' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. 6123-4567'), { target: { value: '61234567' } });
    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Nala' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Gato' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Revisión' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    expect(await screen.findByText(/Horario ocupado/i)).toBeTruthy();
    expect(postClientesCalls).toBe(1);
    expect(getClientesCalls).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    await waitFor(() => expect(intentoCita).toBe(2));
    expect(postClientesCalls).toBe(1);
    expect(getClientesCalls).toBe(1);
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
  });

  it('envía pacienteNombre/pacienteEspecie en POST /citas/grupo y limpia pacienteId de acompañantes al cambiar de teléfono/cliente', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61111111') {
        return [{ id: 'cli-a', telefonoWhatsapp: '+50761111111', nombreCompleto: 'Cliente A', ausenciasStrikes: 0, bloqueado: false }];
      }
      if (path === '/pacientes?clienteId=cli-a') {
        return [{ id: 'pac-a1', nombre: 'Toby' }];
      }
      if (path === '/clientes?q=62222222') {
        return [{ id: 'cli-b', telefonoWhatsapp: '+50762222222', nombreCompleto: 'Cliente B', ausenciasStrikes: 0, bloqueado: false }];
      }
      if (path === '/pacientes?clienteId=cli-b') {
        return [];
      }
      if (path === '/citas/grupo' && opts?.method === 'POST') {
        return { citas: [{ id: 'c1' }, { id: 'c2' }] };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '61111111' } });
    fireEvent.blur(telInput);

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-a'));

    fireEvent.click(screen.getByRole('button', { name: /\+ Agregar acompañante/i }));
    const selectAcomp = await screen.findByLabelText('Paciente del acompañante 1');
    fireEvent.change(selectAcomp, { target: { value: 'pac-a1' } });
    expect((selectAcomp as HTMLSelectElement).value).toBe('pac-a1');

    // Cambiar teléfono a otro cliente sin mascotas -> debe limpiar pacienteId del acompañante
    fireEvent.change(telInput, { target: { value: '62222222' } });
    fireEvent.blur(telInput);
    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-b'));

    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Luna' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Gato' } });
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Control' },
    });
    fireEvent.change(screen.getByPlaceholderText('Motivo de la visita'), {
      target: { value: 'Segundo paciente' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/grupo', expect.objectContaining({ method: 'POST' }));
    });

    const grupoCall = mockedFetchApi.mock.calls.find((c) => c[0] === '/citas/grupo');
    const body = JSON.parse(String((grupoCall?.[1] as RequestInit)?.body));
    expect(body.citas[0]).toMatchObject({
      clienteId: 'cli-b',
      pacienteNombre: 'Luna',
      pacienteEspecie: 'Gato',
    });
    expect(body.citas[0].pacienteId).toBeUndefined();
    expect(body.citas[1].clienteId).toBe('cli-b');
    expect(body.citas[1].pacienteId).toBeUndefined();
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes', expect.anything());
  });

  it('busca al dueño automáticamente al escribir un teléfono válido sin esperar a onBlur y muestra sus mascotas', async () => {
    vi.useFakeTimers();
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61234567') {
        return [
          {
            id: 'cli-auto',
            telefonoWhatsapp: '+50761234567',
            nombreCompleto: 'Elena',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/pacientes?clienteId=cli-auto') {
        return [{ id: 'pac-auto-1', nombre: 'Copito' }];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedFetchApi).toHaveBeenCalledWith('/servicios');

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '612' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/clientes?q=612');

    fireEvent.change(telInput, { target: { value: '61234567' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
      await Promise.resolve();
    });

    expect(mockedFetchApi).toHaveBeenCalledWith('/clientes?q=61234567');
    expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-auto');
    expect(screen.getByRole('option', { name: 'Copito' })).toBeTruthy();
  });

  it('descarta respuestas atrasadas cuando el teléfono cambia antes de que responda la búsqueda anterior', async () => {
    let resolverPrimera!: (value: unknown) => void;
    const primeraPromesa = new Promise((resolve) => {
      resolverPrimera = resolve;
    });

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61111111') {
        return primeraPromesa;
      }
      if (path === '/clientes?q=62222222') {
        return [
          {
            id: 'cli-nuevo',
            telefonoWhatsapp: '+50762222222',
            nombreCompleto: 'Nuevo',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/pacientes?clienteId=cli-nuevo') {
        return [{ id: 'pac-nuevo', nombre: 'Boby' }];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '61111111' } });
    fireEvent.blur(telInput);

    fireEvent.change(telInput, { target: { value: '62222222' } });
    fireEvent.blur(telInput);

    expect(await screen.findByRole('option', { name: 'Boby' })).toBeTruthy();

    // Llega tarde la respuesta del primer teléfono: no debe pisar a "Boby"
    resolverPrimera([
      {
        id: 'cli-viejo',
        telefonoWhatsapp: '+50761111111',
        nombreCompleto: 'Viejo',
        ausenciasStrikes: 0,
        bloqueado: false,
      },
    ]);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Boby' })).toBeTruthy();
    });
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/pacientes?clienteId=cli-viejo');
  });

  it('al llegar la respuesta de búsqueda no pisa «Sin mascota» ni un nombre de mascota ya escrito', async () => {
    let resolverClientes!: (value: unknown) => void;
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61234567') {
        return new Promise((resolve) => {
          resolverClientes = resolve;
        });
      }
      if (path === '/pacientes?clienteId=cli-1') {
        return [{ id: 'pac-1', nombre: 'Michi' }];
      }
      if (path === '/citas' && opts?.method === 'POST') {
        return { id: 'cita-ok' };
      }
      return [];
    });

    // Caso 1: usuario ya escribió nombre de mascota antes de llegar la respuesta
    const view1 = render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput1 = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput1, { target: { value: '61234567' } });
    fireEvent.blur(telInput1);

    fireEvent.change(screen.getByLabelText(/Nombre de la mascota/i), { target: { value: 'Firulais' } });
    fireEvent.change(screen.getByLabelText(/Especie/i), { target: { value: 'Perro' } });

    resolverClientes([
      {
        id: 'cli-1',
        telefonoWhatsapp: '+50761234567',
        nombreCompleto: 'Sofía',
        ausenciasStrikes: 0,
        bloqueado: false,
      },
    ]);

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-1'));
    expect((screen.getByLabelText(/Nombre de la mascota/i) as HTMLInputElement).value).toBe('Firulais');
    view1.unmount();

    // Caso 2: usuario marcó «Sin mascota» antes de llegar la respuesta -> no exige mascota al enviar
    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));
    const telInput2 = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput2, { target: { value: '61234567' } });
    fireEvent.blur(telInput2);

    fireEvent.click(screen.getByRole('switch', { name: /Sin mascota/i }));
    resolverClientes([
      {
        id: 'cli-1',
        telefonoWhatsapp: '+50761234567',
        nombreCompleto: 'Sofía',
        ausenciasStrikes: 0,
        bloqueado: false,
      },
    ]);

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/pacientes?clienteId=cli-1'));
    expect((screen.getByLabelText('Mascota') as HTMLSelectElement).value).toBe('');
    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Consulta sin mascota' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas', expect.objectContaining({ method: 'POST' }));
    });
  });

  it('cambiar solo el formato del mismo número (espacios/guiones/+507) no borra cliente ni mascotas elegidas', async () => {
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61234567') {
        return [
          {
            id: 'cli-fmt',
            telefonoWhatsapp: '+50761234567',
            nombreCompleto: 'Sofía',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/pacientes?clienteId=cli-fmt') {
        return [
          { id: 'pac-1', nombre: 'Michi' },
          { id: 'pac-2', nombre: 'Toby' },
        ];
      }
      if (path === '/citas/grupo' && opts?.method === 'POST') {
        return { citas: [{ id: 'c1' }, { id: 'c2' }] };
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');
    fireEvent.change(telInput, { target: { value: '61234567' } });
    fireEvent.blur(telInput);

    const selectMascota = (await screen.findByLabelText('Mascota')) as HTMLSelectElement;
    fireEvent.change(selectMascota, { target: { value: 'pac-1' } });
    fireEvent.click(screen.getByRole('button', { name: /\+ Agregar acompañante/i }));
    const selectAcomp = (await screen.findByLabelText('Paciente del acompañante 1')) as HTMLSelectElement;
    fireEvent.change(selectAcomp, { target: { value: 'pac-2' } });

    // Reformatear el mismo número con guiones, espacios y +507
    fireEvent.change(telInput, { target: { value: '6123-4567' } });
    fireEvent.change(telInput, { target: { value: '6123 4567' } });
    fireEvent.change(telInput, { target: { value: '+507 6123-4567' } });
    fireEvent.blur(telInput);

    expect((screen.getByLabelText('Mascota') as HTMLSelectElement).value).toBe('pac-1');
    expect((screen.getByLabelText('Paciente del acompañante 1') as HTMLSelectElement).value).toBe('pac-2');

    fireEvent.change(screen.getByPlaceholderText('Ej. Chequeo de rutina, vacunación...'), {
      target: { value: 'Vacuna' },
    });
    fireEvent.change(screen.getByPlaceholderText('Motivo de la visita'), {
      target: { value: 'Baño' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/citas/grupo', expect.objectContaining({ method: 'POST' }));
    });
    const grupoCall = mockedFetchApi.mock.calls.find((c) => c[0] === '/citas/grupo');
    const body = JSON.parse(String((grupoCall?.[1] as RequestInit)?.body));
    expect(body.citas[0]).toMatchObject({ clienteId: 'cli-fmt', pacienteId: 'pac-1' });
    expect(body.citas[1]).toMatchObject({ clienteId: 'cli-fmt', pacienteId: 'pac-2' });
    expect(mockedFetchApi).not.toHaveBeenCalledWith('/clientes', expect.anything());
  });

  it('si el nombre se autocompletó desde un cliente y cambia a otro número sin editarlo, lo limpia o reemplaza', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Consulta', duracionMinutos: 30, precioBase: 25, activo: true }];
      }
      if (path === '/clientes?q=61111111') {
        return [
          {
            id: 'cli-1',
            telefonoWhatsapp: '+50761111111',
            nombreCompleto: 'Carlos Pérez',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/clientes?q=62222222') {
        return [
          {
            id: 'cli-2',
            telefonoWhatsapp: '+50762222222',
            nombreCompleto: 'María López',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/clientes?q=63333333') {
        return [];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <QuickWalkInModal
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Dra. Ana' }]}
        />
      </TenantProvider>,
    );

    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));

    const nombreInput = screen.getByPlaceholderText('Ej. Pedro Gómez') as HTMLInputElement;
    const telInput = screen.getByPlaceholderText('Ej. 6123-4567');

    // 1. Autocompleta desde cliente 1
    fireEvent.change(telInput, { target: { value: '61111111' } });
    fireEvent.blur(telInput);
    await waitFor(() => expect(nombreInput.value).toBe('Carlos Pérez'));

    // 2. Cambia a cliente nuevo sin editar el nombre -> limpia el nombre anterior
    fireEvent.change(telInput, { target: { value: '63333333' } });
    expect(nombreInput.value).toBe('');
    fireEvent.blur(telInput);
    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/clientes?q=63333333'));
    expect(nombreInput.value).toBe('');

    // 3. Vuelve a cliente 1 y cambia directo a cliente 2 -> reemplaza por el del cliente 2
    fireEvent.change(telInput, { target: { value: '61111111' } });
    fireEvent.blur(telInput);
    await waitFor(() => expect(nombreInput.value).toBe('Carlos Pérez'));

    fireEvent.change(telInput, { target: { value: '62222222' } });
    expect(nombreInput.value).toBe('');
    fireEvent.blur(telInput);
    await waitFor(() => expect(nombreInput.value).toBe('María López'));

    // 4. Si el usuario edita el nombre manualmente, cambiar de teléfono NO lo borra
    fireEvent.change(nombreInput, { target: { value: 'Nombre Manual' } });
    fireEvent.change(telInput, { target: { value: '63333333' } });
    expect(nombreInput.value).toBe('Nombre Manual');
  });
});

describe('QuickWalkInModal - teléfono de otro nombre y cierre accidental', () => {
  const AVISO = /Este teléfono ya está registrado a nombre de/i;
  let citas: string[];

  beforeEach(() => {
    citas = [];
    mockedFetchApi.mockReset();
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/servicios') {
        return [{ id: 'srv-1', nombre: 'Corte', duracionMinutos: 30, precioBase: 15, activo: true }];
      }
      if (path === '/clientes' && opts?.method === 'POST') throw new Error('Ya existe');
      if (path.startsWith('/clientes?q=')) {
        return [
          {
            id: 'cli-1',
            telefonoWhatsapp: '+50761234567',
            nombreCompleto: 'Marta Gómez',
            ausenciasStrikes: 0,
            bloqueado: false,
          },
        ];
      }
      if (path === '/citas') citas.push(String(opts?.body));
      return {};
    });
  });

  afterEach(() => cleanup());

  async function abrir(onClose = vi.fn()) {
    render(
      <TenantProvider tenant={tenantDemo}>
        <QuickWalkInModal
          onClose={onClose}
          onSuccess={vi.fn()}
          empleados={[{ id: 'emp-1', nombreCompleto: 'Carlos' }]}
        />
      </TenantProvider>,
    );
    await waitFor(() => expect(mockedFetchApi).toHaveBeenCalledWith('/servicios'));
    return onClose;
  }

  const escribirNombre = (value: string) =>
    fireEvent.change(screen.getByPlaceholderText('Ej. Pedro Gómez'), { target: { value } });
  const escribirTelefono = () =>
    fireEvent.change(screen.getByPlaceholderText('Ej. 6123-4567'), { target: { value: '61234567' } });
  const tocarFuera = () => {
    const fondo = document.querySelector('[data-slot="dialog-viewport"]')!;
    fireEvent.pointerDown(fondo, { button: 0, pointerType: 'mouse' });
    fireEvent.mouseDown(fondo, { button: 0 });
    fireEvent.pointerUp(fondo, { button: 0, pointerType: 'mouse' });
    fireEvent.mouseUp(fondo, { button: 0 });
    fireEvent.click(fondo, { button: 0 });
  };

  it('avisa si el teléfono es de un cliente con otro nombre, y no si solo cambian tildes o mayúsculas', async () => {
    await abrir();
    escribirNombre('Luis Pérez');
    escribirTelefono();

    expect(await screen.findByText(AVISO)).toBeTruthy();
    expect(screen.getByText('Marta Gómez')).toBeTruthy();

    escribirNombre('  marta GOMEZ ');
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it('si se confirma antes de que llegue la búsqueda, no agenda en silencio: avisa y exige confirmar otra vez', async () => {
    await abrir();
    escribirNombre('Luis Pérez');
    escribirTelefono();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));

    expect(await screen.findByText(AVISO)).toBeTruthy();
    expect(citas).toHaveLength(0);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Confirmar cita/i }).hasAttribute('disabled'),
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cita/i }));
    await waitFor(() => expect(citas).toHaveLength(1));
    expect(citas[0]).toContain('"clienteId":"cli-1"');
  });

  it('sin datos se cierra al tocar fuera', async () => {
    const onClose = await abrir();
    tocarFuera();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('con datos no se cierra al tocar fuera, pero sí con Cancelar y con la X', async () => {
    const onClose = await abrir();
    escribirNombre('Luis');
    tocarFuera();
    await new Promise((r) => setTimeout(r, 50));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
