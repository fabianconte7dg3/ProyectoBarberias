import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { HorarioLocalCard } from './HorarioLocalCard';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

const tenantVet: TenantPublica = {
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

function renderCard() {
  return render(
    <TenantProvider tenant={tenantVet}>
      <HorarioLocalCard />
    </TenantProvider>,
  );
}

describe('HorarioLocalCard', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra estado sin configurar con terminología del negocio cuando no hay horario del local', async () => {
    mockedFetchApi.mockResolvedValueOnce([]);

    renderCard();

    await waitFor(() => {
      expect(screen.queryByText(/Sin configurar/i)).not.toBeNull();
    });
    expect(
      screen.queryByText(/Cada veterinario sin horario propio heredará estas horas/i),
    ).not.toBeNull();
    expect(screen.queryByText(/Aún no has guardado un horario del local/i)).not.toBeNull();
  });

  it('precarga horas guardadas y guarda cambios en POST /horarios/local', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '08:00:00',
          horaFin: '17:00:00',
          horaAlmuerzoInicio: '12:00:00',
          horaAlmuerzoFin: '13:00:00',
        },
      ])
      .mockResolvedValueOnce({ message: 'Horario del local actualizado correctamente.' });

    renderCard();

    await waitFor(() => {
      expect(screen.queryByText(/Configurado/i)).not.toBeNull();
    });

    const inicioLunes = screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement;
    expect(inicioLunes.value).toBe('08:00');

    fireEvent.change(inicioLunes, { target: { value: '08:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar horario del local/i }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith('/horarios/local', {
        method: 'POST',
        body: JSON.stringify({
          dias: [
            {
              diaSemana: 'lunes',
              horaInicio: '08:30',
              horaFin: '17:00',
              horaAlmuerzoInicio: '12:00',
              horaAlmuerzoFin: '13:00',
            },
          ],
        }),
      });
    });

    await waitFor(() => {
      expect(screen.queryByText(/Horario del local guardado correctamente/i)).not.toBeNull();
    });
  });

  it('muestra error de validación devuelto por el servidor al guardar', async () => {
    mockedFetchApi
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('El horario de almuerzo debe estar contenido dentro de la jornada.'));

    renderCard();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Guardar horario del local/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Guardar horario del local/i }));

    await waitFor(() => {
      expect(
        screen.queryByText(/El horario de almuerzo debe estar contenido dentro de la jornada/i),
      ).not.toBeNull();
    });
  });

  it('muestra el error y Reintentar sin "Sin configurar" ni botón Guardar si falla GET /horarios/local, y recupera al reintentar', async () => {
    mockedFetchApi
      .mockRejectedValueOnce(new Error('Error de red al cargar local'))
      .mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          activo: true,
          horaInicio: '08:00:00',
          horaFin: '17:00:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
      ]);

    renderCard();

    await waitFor(() => {
      expect(screen.queryByText(/Error de red al cargar local/i)).not.toBeNull();
    });

    expect(screen.queryByText(/Sin configurar/i)).toBeNull();
    expect(screen.queryByText(/Aún no has guardado un horario del local/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Guardar horario del local/i })).toBeNull();
    expect(screen.queryByLabelText('Inicio turno Lunes')).toBeNull();

    const retryBtn = screen.getByRole('button', { name: /Reintentar/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Configurado/i)).not.toBeNull();
    });
    expect(screen.getByRole('button', { name: /Guardar horario del local/i })).toBeTruthy();
    expect((screen.getByLabelText('Inicio turno Lunes') as HTMLInputElement).value).toBe('08:00');
  });
});
