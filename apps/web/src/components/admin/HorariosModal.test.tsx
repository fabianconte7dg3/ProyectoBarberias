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
    consoleSpy.mockRestore();
  });

  it('muestra el aviso cuando el empleado no tiene horario guardado y lo oculta al guardar', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([]) // GET /horarios/empleado/emp-1
      .mockResolvedValueOnce([]) // GET /horarios/bloqueos/emp-1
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
});
