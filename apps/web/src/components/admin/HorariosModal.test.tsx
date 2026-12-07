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

    const lunesCheckbox = screen.getByRole('checkbox', { name: /Lunes/i });
    fireEvent.click(lunesCheckbox);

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
});
