import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import AdminPacienteFichaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { fetchApi } from '@/lib/api';
import type { PacienteFichaResponse } from '@/lib/carnet-salud';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'veterinaria-piloto', pacienteId: 'pac-1' }),
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchApi: vi.fn(),
  };
});

const mockedFetchApi = vi.mocked(fetchApi);

const tenantVet: TenantPublica = {
  nombreComercial: 'Veterinaria Piloto',
  slug: 'veterinaria-piloto',
  telefonoNegocio: '60000000',
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

function makeFichaBase(): PacienteFichaResponse {
  return {
    paciente: {
      id: 'pac-1',
      nombre: 'Firulais',
      numeroExpediente: 7,
      activo: true,
      tieneEnlaceCarnet: false,
      especie: 'Perro',
      raza: 'Mestizo',
      alergias: 'Penicilina',
      sexo: 'macho',
      color: 'Café',
      fecha_nacimiento: '2023-01-10',
      microchip: 'MC-123',
      habitat: 'ambos',
      observaciones: 'Muy dócil',
    },
    cliente: {
      id: 'cli-1',
      nombre: 'Ana Gómez',
      telefono: '61112222',
    },
    registros: [
      {
        id: 'reg-1',
        tipo: 'vacuna' as const,
        fecha: '2026-10-01',
        nombre: 'Rabia',
        lote: 'L-90',
        fechaCaducidad: null,
        pesoLb: 25,
        temperaturaC: 38.4,
        proximaDosis: '2027-10-01',
        notas: null,
        externo: false,
        empleadoId: 'u-vet',
        empleadoNombre: 'Dr. Mateo',
        avisoEnviadoAt: null,
        anuladoAt: null,
        createdAt: '2026-10-01T10:00:00.000Z',
      },
      {
        id: 'reg-0',
        tipo: 'control' as const,
        fecha: '2026-06-01',
        nombre: null,
        lote: null,
        fechaCaducidad: null,
        pesoLb: 22,
        temperaturaC: null,
        proximaDosis: null,
        notas: null,
        externo: false,
        empleadoId: 'u-otro',
        empleadoNombre: 'Dra. Sofía',
        avisoEnviadoAt: null,
        anuladoAt: null,
        createdAt: '2026-06-01T10:00:00.000Z',
      },
    ],
  };
}

describe('AdminPacienteFichaPage', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    vi.stubGlobal('localStorage', mockStorage);
    Object.defineProperty(window, 'localStorage', { value: mockStorage, configurable: true });
    useAdminStore.persist.setOptions({ storage: createJSONStorage(() => mockStorage) });
    useAdminStore.getState().login(
      { id: 'u-vet', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );
    pushMock.mockReset();
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('muestra cabecera, alergias, gráfica de peso, notas propias filtradas y oculta botones clínicos a recepción', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-rec',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'recepcion',
          nombreCompleto: 'Recepción',
        };
      }
      if (path === '/pacientes/pac-1/ficha') {
        return makeFichaBase();
      }
      if (path === '/notas-clinicas/mias') {
        return [
          {
            id: 'nc-1',
            pacienteId: 'pac-1',
            diagnostico: 'Otitis leve',
            tratamiento: 'Gotas óticas 7 días',
            proximaRevisionEn: null,
            createdAt: '2026-10-01T10:30:00.000Z',
            cita: { inicioEstimado: '2026-10-01T10:00:00.000Z', notas: 'Se rasca la oreja' },
          },
          {
            id: 'nc-otra',
            pacienteId: 'pac-999',
            diagnostico: 'Nota de otra mascota',
            tratamiento: null,
            proximaRevisionEn: null,
            createdAt: '2026-10-01T11:00:00.000Z',
            cita: null,
          },
        ];
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    useAdminStore.getState().login(
      { id: 'u-rec', nombreCompleto: 'Recepción', rol: 'recepcion' },
      'veterinaria-piloto',
    );

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacienteFichaPage />
      </TenantProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Firulais' })).toBeTruthy();
    expect(screen.getByText('EXP-0007')).toBeTruthy();
    // Alergias destacadas
    expect(screen.getByText('Alergias conocidas')).toBeTruthy();
    expect(screen.getByText('Penicilina')).toBeTruthy();

    // Último peso en lb y kg y variación respecto al anterior (+3 lb)
    expect(screen.getAllByText('25 lb (11.3 kg)').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('+3 lb')).toBeTruthy();
    // Gráfica SVG con 2 puntos
    expect(screen.getByRole('img', { name: /Gráfica de evolución de peso \(2 mediciones\)/i })).toBeTruthy();

    // Recepción NO ve Vacuna ni Desparasitación
    expect(screen.queryByRole('button', { name: 'Vacuna' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desparasitación' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Peso y temperatura' })).toBeTruthy();

    // Notas filtradas por pacienteId
    expect(screen.getByText(/Otitis leve/)).toBeTruthy();
    expect(screen.queryByText(/Nota de otra mascota/)).toBeNull();
    // No se muestra peso_kg
    expect(screen.queryByText(/peso_kg/i)).toBeNull();
  });

  it('permite al veterinario registrar vacuna con atajo +1 año y carnet de papel, anular registro y gestionar enlace público', async () => {
    const clipboardMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboardMock },
      configurable: true,
    });

    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-vet',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path === '/pacientes/pac-1/ficha' && (!opts?.method || opts.method === 'GET')) {
        return makeFichaBase();
      }
      if (path === '/notas-clinicas/mias') {
        return [];
      }
      if (path === '/pacientes/pac-1/registros' && opts?.method === 'POST') {
        const body = JSON.parse(String(opts.body));
        return {
          id: 'reg-nuevo',
          tipo: body.tipo,
          fecha: body.fecha,
          nombre: body.nombre,
          lote: body.lote ?? null,
          fechaCaducidad: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: body.proximaDosis ?? null,
          notas: null,
          externo: Boolean(body.externo),
          empleadoId: 'u-vet',
          empleadoNombre: 'Dr. Mateo',
          avisoEnviadoAt: null,
          anuladoAt: null,
          createdAt: new Date().toISOString(),
        };
      }
      if (path === '/registros-salud/reg-1/anular' && opts?.method === 'PATCH') {
        return {
          ...makeFichaBase().registros[0],
          anuladoAt: '2026-12-07T16:00:00.000Z',
        };
      }
      if (path === '/pacientes/pac-1/carnet-enlace' && opts?.method === 'POST') {
        const body = JSON.parse(String(opts.body));
        return { token: body.regenerar ? 'token_nuevo_2' : 'token_inicial_1' };
      }
      if (path === '/pacientes/pac-1/carnet-enlace' && opts?.method === 'DELETE') {
        return { ok: true };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacienteFichaPage />
      </TenantProvider>,
    );

    const btnVacuna = await screen.findByRole('button', { name: 'Vacuna' });
    fireEvent.click(btnVacuna);

    const dialog = await screen.findByRole('dialog');
    const inputVacuna = within(dialog).getByLabelText(/Vacuna/i) as HTMLInputElement;
    fireEvent.change(inputVacuna, { target: { value: 'Séxtuple' } });

    // Atajo +1 año solo rellena la fecha (no envía el form todavía)
    fireEvent.click(within(dialog).getByRole('button', { name: '+1 año' }));
    expect(mockedFetchApi).not.toHaveBeenCalledWith(
      '/pacientes/pac-1/registros',
      expect.anything(),
    );

    // Casilla "Copiada del carnet de papel"
    fireEvent.click(within(dialog).getByRole('switch', { name: /Copiada del carnet de papel/i }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar registro' }));

    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/pacientes/pac-1/registros',
        expect.objectContaining({
          method: 'POST',
        }),
      );
    });
    expect((await screen.findAllByText('Séxtuple')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Carnet de papel')).toBeTruthy();

    // Anular registro propio (reg-1, Rabia) con ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: 'Anular Rabia' }));
    const confirmAnular = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmAnular).getByRole('button', { name: 'Anular registro' }));
    expect(await screen.findByText('Anulado')).toBeTruthy();

    // Crear enlace del carnet del dueño, copiar de forma síncrona, regenerar y desactivar
    fireEvent.click(screen.getByRole('button', { name: 'Crear enlace del carnet' }));
    expect(await screen.findByDisplayValue(/\/veterinaria-piloto\/carnet\/token_inicial_1/)).toBeTruthy();

    const verLink = screen.getByRole('link', { name: /Ver carnet/i });
    expect(verLink.getAttribute('href')).toContain('/veterinaria-piloto/carnet/token_inicial_1');
    expect(verLink.getAttribute('target')).toBe('_blank');
    expect(verLink.getAttribute('rel')).toBe('noopener noreferrer');

    const waLink = screen.getByRole('link', { name: /Enviar por WhatsApp/i });
    expect(waLink.getAttribute('href')).toContain('https://wa.me/50761112222?text=');
    expect(waLink.getAttribute('target')).toBe('_blank');

    fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await waitFor(() => {
      expect(clipboardMock).toHaveBeenCalledWith(
        expect.stringContaining('/veterinaria-piloto/carnet/token_inicial_1'),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Generar uno nuevo' }));
    const confirmRegenerar = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmRegenerar).getByRole('button', { name: 'Generar nuevo' }));
    expect(await screen.findByDisplayValue(/\/veterinaria-piloto\/carnet\/token_nuevo_2/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar enlace' }));
    const confirmRevocar = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmRevocar).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByRole('button', { name: 'Crear enlace del carnet' })).toBeTruthy();
  });

  it('precarga enlace activo al abrir, muestra bloque Pendiente con acceso directo, valida step 0.01/min, pide confirmación en duplicado y oculta acciones si inactiva', async () => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Panama' });
    const ayerDate = new Date();
    ayerDate.setDate(ayerDate.getDate() - 1);
    const ayer = ayerDate.toLocaleDateString('en-CA', { timeZone: 'America/Panama' });

    const fichaConPendiente = makeFichaBase();
    fichaConPendiente.paciente.tieneEnlaceCarnet = true;
    fichaConPendiente.registros = [
      {
        id: 'reg-pendiente',
        tipo: 'vacuna' as const,
        fecha: '2025-12-01',
        nombre: 'Rabia',
        lote: 'L-1',
        fechaCaducidad: null,
        pesoLb: null,
        temperaturaC: null,
        proximaDosis: ayer,
        notas: null,
        externo: false,
        empleadoId: 'u-vet',
        empleadoNombre: 'Dr. Mateo',
        avisoEnviadoAt: null,
        anuladoAt: null,
        createdAt: '2025-12-01T10:00:00.000Z',
      },
      {
        id: 'reg-control',
        tipo: 'control' as const,
        fecha: hoy,
        nombre: null,
        lote: null,
        fechaCaducidad: null,
        pesoLb: 22,
        temperaturaC: 38.2,
        proximaDosis: null,
        notas: null,
        externo: false,
        empleadoId: 'u-vet',
        empleadoNombre: 'Dr. Mateo',
        avisoEnviadoAt: null,
        anuladoAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-vet',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path === '/pacientes/pac-1/ficha') {
        return fichaConPendiente;
      }
      if (path === '/notas-clinicas/mias') {
        return [];
      }
      if (path === '/pacientes/pac-1/carnet-enlace' && opts?.method === 'POST') {
        return { token: 'token_precargado_123' };
      }
      if (path === '/pacientes/pac-1/registros' && opts?.method === 'POST') {
        const body = JSON.parse(String(opts.body));
        return {
          id: 'reg-dup-1',
          tipo: body.tipo,
          fecha: body.fecha,
          nombre: body.nombre ?? null,
          lote: null,
          fechaCaducidad: null,
          pesoLb: body.pesoLb ?? null,
          temperaturaC: body.temperaturaC ?? null,
          proximaDosis: body.proximaDosis ?? null,
          notas: null,
          externo: false,
          empleadoId: 'u-vet',
          empleadoNombre: 'Dr. Mateo',
          avisoEnviadoAt: null,
          anuladoAt: null,
          createdAt: new Date().toISOString(),
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const { unmount } = render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacienteFichaPage />
      </TenantProvider>,
    );

    // Enlace precargado automáticamente sin tocar ningún botón
    expect(await screen.findByDisplayValue(/\/veterinaria-piloto\/carnet\/token_precargado_123/)).toBeTruthy();

    // Bloque Pendiente y lista única de Peso con "Fecha:" (sin "Aplicada:" ni duplicación)
    expect(screen.getByText('Pendiente')).toBeTruthy();
    expect(screen.getByText('Vacuna: Rabia')).toBeTruthy();
    expect(screen.queryByText(/Controles de peso y temperatura registrados/i)).toBeNull();
    expect(screen.getByText(/Fecha:/)).toBeTruthy();
    expect(screen.queryByText(/Aplicada:.*22 lb/)).toBeNull();

    // Acceso directo desde Pendiente pre-rellena el nombre en el diálogo
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    const dialogVacuna = await screen.findByRole('dialog');
    const inputVacuna = within(dialogVacuna).getByLabelText(/Vacuna/i) as HTMLInputElement;
    expect(inputVacuna.value).toBe('Rabia');
    const inputPeso = within(dialogVacuna).getByLabelText(/Peso \(lb\)/i) as HTMLInputElement;
    expect(inputPeso.getAttribute('step')).toBe('0.01');
    const inputProxima = within(dialogVacuna).getByLabelText(/Próxima dosis/i) as HTMLInputElement;
    expect(inputProxima.getAttribute('min')).not.toBe(hoy);

    fireEvent.click(within(dialogVacuna).getByRole('button', { name: 'Cancelar' }));

    // Doble registro de control en la misma fecha pide confirmación
    fireEvent.click(screen.getByRole('button', { name: 'Peso y temperatura' }));
    const dialogControl = await screen.findByRole('dialog');
    fireEvent.change(within(dialogControl).getByLabelText(/Peso \(lb\)/i), {
      target: { value: '22.25' },
    });
    fireEvent.click(within(dialogControl).getByRole('button', { name: 'Guardar registro' }));
    expect(await within(dialogControl).findByText('Posible registro duplicado')).toBeTruthy();
    fireEvent.click(within(dialogControl).getByRole('button', { name: 'Guardar de todas formas' }));
    await waitFor(() => {
      expect(mockedFetchApi).toHaveBeenCalledWith(
        '/pacientes/pac-1/registros',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    unmount();

    // Mascota inactiva muestra "Mascota inactiva" y oculta acciones
    const fichaInactiva = makeFichaBase();
    fichaInactiva.paciente.activo = false;
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-vet',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'admin',
          nombreCompleto: 'Admin',
        };
      }
      if (path === '/pacientes/pac-1/ficha') return fichaInactiva;
      if (path === '/notas-clinicas/mias') return [];
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminPacienteFichaPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Mascota inactiva')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vacuna' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Crear enlace del carnet' })).toBeNull();
  });
});
