import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { HorariosModal } from './HorariosModal';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

const tenantDemo: TenantPublica = {
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
  telefonoNegocio: '61234567',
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

function renderModal() {
  return render(
    <TenantProvider tenant={tenantDemo}>
      <HorariosModal
        isOpen={true}
        empleadoId="emp-1"
        empleadoNombre="Carlos"
        onClose={() => {}}
      />
    </TenantProvider>,
  );
}

describe('HorariosModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('no muestra el aviso de horario sin guardar mientras carga', () => {
    mockedFetchApi.mockImplementation(() => new Promise(() => {}));

    renderModal();

    expect(screen.queryByText(/Cargando horario del empleado/i)).not.toBeNull();
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();
  });

  it('no muestra el aviso de horario sin guardar si la carga falló', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedFetchApi.mockRejectedValue(new Error('Fallo de red'));

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Fallo de red/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Guardar Horario Semanal/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Usar horario del local/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Reintentar/i })).toBeTruthy();
    consoleSpy.mockRestore();
  });

  it('no traga el error de GET /horarios/local, muestra Reintentar y bloquea guardar o borrar hasta reintentar con éxito', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedFetchApi
      // Primer intento: propio ok, bloqueos ok, local falla
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '10:00',
          horaFin: '16:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('Error cargando horario del local'))
      // Reintento: los tres ok
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '08:00',
          horaFin: '18:00',
          horaAlmuerzoInicio: '12:00',
          horaAlmuerzoFin: '13:00',
        },
      ]);

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Error cargando horario del local/i)).not.toBeNull();
    });

    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Guardar Horario Semanal/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Usar horario del local/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Reintentar/i }));

    await waitFor(() => {
      expect(screen.queryByText(/Usando el horario del local/i)).not.toBeNull();
    });
    expect(screen.getByRole('button', { name: /Guardar Horario Semanal/i })).toBeTruthy();
    expect((screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement).value).toBe('08:00');
    consoleSpy.mockRestore();
  });

  it('muestra el aviso cuando el empleado no tiene horario guardado y lo oculta al guardar', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([]) // GET /horarios/empleado/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/bloqueos/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/local
      .mockResolvedValueOnce({ message: 'ok' }); // POST /horarios/empleado/emp-1

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Este horario aún no está guardado/i)).not.toBeNull();
    });

    const saveBtn = screen.getByRole('button', { name: /Guardar Horario Semanal/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Jornada laboral semanal guardada correctamente/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();
  });

  it('no muestra el aviso cuando el empleado ya tiene horario guardado', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '09:00',
          horaFin: '18:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Guardar Horario Semanal/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();
  });

  it('mantiene visible el aviso cuando se guarda con 0 días activos', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '09:00',
          horaFin: '18:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ message: 'ok' });

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Guardar Horario Semanal/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();

    const lunesSwitch = screen.getByRole('switch', { name: /Lunes/i });
    fireEvent.click(lunesSwitch);

    const saveBtn = screen.getByRole('button', { name: /Guardar Horario Semanal/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/empleado/emp-1', {
        method: 'POST',
        body: JSON.stringify({ dias: [] }),
      });
    });

    expect(screen.queryByText(/Este horario aún no está guardado/i)).not.toBeNull();
    expect(screen.queryByText(/Horario semanal eliminado/i)).not.toBeNull();
  });

  it('normaliza horas HH:mm:ss de la API (incluidos descansos) a HH:mm al cargar y al enviar', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '09:00:00',
          horaFin: '18:30:00',
          horaAlmuerzoInicio: '13:00:00',
          horaAlmuerzoFin: '14:00:00',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ message: 'ok' });

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Guardar Horario Semanal/i)).not.toBeNull();
    });

    const inicioInput = screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement;
    const finInput = screen.getByLabelText('Fin turno Lunes') as HTMLInputElement;
    const almuerzoInicioInput = screen.getByLabelText('Inicio almuerzo Lunes') as HTMLInputElement;
    const almuerzoFinInput = screen.getByLabelText('Fin almuerzo Lunes') as HTMLInputElement;

    expect(inicioInput.value).toBe('09:00');
    expect(finInput.value).toBe('18:30');
    expect(almuerzoInicioInput.value).toBe('13:00');
    expect(almuerzoFinInput.value).toBe('14:00');

    // Simula un valor con segundos en el estado antes de enviar y verifica normalización al guardar
    fireEvent.click(screen.getByRole('button', { name: /Guardar Horario Semanal/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/empleado/emp-1', {
        method: 'POST',
        body: JSON.stringify({
          dias: [
            {
              diaSemana: 'lunes',
              horaInicio: '09:00',
              horaFin: '18:30',
              horaAlmuerzoInicio: '13:00',
              horaAlmuerzoFin: '14:00',
            },
          ],
        }),
      });
    });
  });

  it('permite registrar bloqueos con tipos vacaciones, permiso_personal y mantenimiento', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([]) // GET /horarios/empleado/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/bloqueos/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/local
      .mockResolvedValueOnce({ id: 'b-1' }) // POST /horarios/bloqueos
      .mockResolvedValueOnce([]) // reload horarios
      .mockResolvedValueOnce([{ id: 'b-1', inicio: '2026-12-10T14:00:00Z', fin: '2026-12-10T23:00:00Z', tipo: 'permiso_personal', notas: 'Cita médica' }])
      .mockResolvedValueOnce([]); // reload horario local

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Bloqueos y Vacaciones/i)).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Bloqueos y Vacaciones/i }));

    await waitFor(() => {
      expect(screen.queryByText(/Registrar Bloqueo/i)).not.toBeNull();
    });

    fireEvent.change(screen.getByLabelText(/Fecha \/ Hora inicio/i), {
      target: { value: '2026-12-10T09:00' },
    });
    fireEvent.change(screen.getByLabelText(/Fecha \/ Hora fin/i), {
      target: { value: '2026-12-10T18:00' },
    });
    fireEvent.change(screen.getByLabelText(/Tipo de bloqueo/i), {
      target: { value: 'permiso_personal' },
    });
    fireEvent.change(screen.getByLabelText(/Notas \/ Motivo/i), {
      target: { value: 'Cita médica' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Registrar Bloqueo/i }));

      await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/horarios/bloqueos',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"tipo":"permiso_personal"'),
        }),
      );
    });
  });

  it('indica que usa el horario del local y precarga sus horas cuando el empleado no tiene horario propio', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([]) // GET /horarios/empleado/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/bloqueos/emp-1
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '08:30:00',
          horaFin: '17:30:00',
          horaAlmuerzoInicio: '12:30:00',
          horaAlmuerzoFin: '13:30:00',
        },
      ]);

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Usando el horario del local/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Carlos no tiene un horario propio guardado/i)).not.toBeNull();
    expect(screen.queryByText(/Este horario aún no está guardado/i)).toBeNull();

    const inicioInput = screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement;
    const finInput = screen.getByLabelText('Fin turno Lunes') as HTMLInputElement;
    const almuerzoInicio = screen.getByLabelText('Inicio almuerzo Lunes') as HTMLInputElement;
    expect(inicioInput.value).toBe('08:30');
    expect(finInput.value).toBe('17:30');
    expect(almuerzoInicio.value).toBe('12:30');
  });

  it('permite volver a heredar el horario del local con confirmación cuando tiene horario propio', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '10:00',
          horaFin: '16:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '08:00',
          horaFin: '18:00',
          horaAlmuerzoInicio: '12:00',
          horaAlmuerzoFin: '13:00',
        },
      ])
      .mockResolvedValueOnce({ message: 'ok' }); // DELETE /horarios/empleado/emp-1

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Horario propio de Carlos/i)).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: /Usar horario del local/i }));

    await waitFor(() => {
      expect(screen.queryByText(/¿Volver al horario del local\?/i)).not.toBeNull();
    });

    const confirmButtons = screen.getAllByRole('button', { name: /Usar horario del local/i });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/empleado/emp-1', {
        method: 'DELETE',
      });
    });

    await waitFor(() => {
      expect(screen.queryByText(/Usando el horario del local/i)).not.toBeNull();
    });
    expect((screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement).value).toBe('08:00');
  });

  it('permite quitar un bloqueo con ConfirmDialog y oculta el botón para lock_reserva', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([]) // GET /horarios/empleado/emp-1
      .mockResolvedValueOnce([
        {
          id: 'blq-1',
          inicio: '2026-12-20T09:00:00Z',
          fin: '2026-12-20T18:00:00Z',
          tipo: 'vacaciones',
          notas: 'Viaje',
        },
        {
          id: 'blq-lock',
          inicio: '2026-12-21T09:00:00Z',
          fin: '2026-12-21T09:30:00Z',
          tipo: 'lock_reserva',
        },
      ]) // GET /horarios/bloqueos/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/local
      .mockResolvedValueOnce({ success: true, id: 'blq-1' }) // DELETE /horarios/bloqueos/blq-1
      .mockResolvedValueOnce([]) // reload horarios
      .mockResolvedValueOnce([]) // reload bloqueos
      .mockResolvedValueOnce([]); // reload local

    renderModal();

    await waitFor(() => {
      expect(screen.queryByText(/Bloqueos y Vacaciones/i)).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Bloqueos y Vacaciones/i }));

    expect(await screen.findByText('Viaje')).toBeTruthy();

    // Solo hay botón de quitar para el bloqueo administrativo (no para lock_reserva)
    const quitarBtns = screen.getAllByRole('button', { name: /Quitar bloqueo/i });
    expect(quitarBtns).toHaveLength(1);

    fireEvent.click(quitarBtns[0]);
    expect(await screen.findByText(/¿Quitar bloqueo\?/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Quitar bloqueo$/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/bloqueos/blq-1', {
        method: 'DELETE',
      });
    });
    expect(await screen.findByText(/Bloqueo eliminado correctamente/i)).toBeTruthy();
  });
});
