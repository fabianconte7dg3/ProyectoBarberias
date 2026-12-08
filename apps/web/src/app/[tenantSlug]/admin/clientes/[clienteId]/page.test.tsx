import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import PerfilClientePage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { fetchApi } from '@/lib/api';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'veterinaria-piloto', clienteId: 'cli-1' }),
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
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [
    { entidad: 'paciente', clave: 'especie', etiqueta: 'Especie', tipo: 'texto', requerido: true },
    { entidad: 'paciente', clave: 'raza', etiqueta: 'Raza', tipo: 'texto', requerido: false },
    { entidad: 'paciente', clave: 'peso_kg', etiqueta: 'Peso (kg)', tipo: 'numero', requerido: false },
    { entidad: 'paciente', clave: 'alergias', etiqueta: 'Alergias conocidas', tipo: 'texto', requerido: false },
  ],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('PerfilClientePage - pestaña de mascotas en veterinaria', () => {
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
      { id: 'u-admin', nombreCompleto: 'Admin', rol: 'admin' },
      'veterinaria-piloto',
    );
    pushMock.mockReset();
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('carga el contador de mascotas sin abrir la pestaña, oculta peso_kg y formatea etiquetas y fechas', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-admin',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'admin',
          nombreCompleto: 'Admin',
        };
      }
      if (path === '/clientes/cli-1') {
        return {
          id: 'cli-1',
          telefonoWhatsapp: '+50761112222',
          nombreCompleto: 'Ana Gómez',
          emailFacturacion: null,
          notasPreferencia: null,
          totalAsistencias: 2,
          ausenciasStrikes: 0,
          totalGastado: 40,
          bloqueado: false,
          aceptaMarketing: true,
          createdAt: '2026-01-01T10:00:00.000Z',
        };
      }
      if (path === '/pacientes?clienteId=cli-1') {
        return [
          {
            id: 'pac-1',
            clienteId: 'cli-1',
            nombre: 'Firulais',
            numeroExpediente: 1,
            camposPersonalizados: {
              especie: 'Perro',
              peso_kg: 18,
              sexo: 'macho',
              fecha_nacimiento: '2023-05-10',
              habitat: 'ambos',
            },
            activo: true,
            createdAt: '2026-01-02T10:00:00.000Z',
          },
        ];
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <PerfilClientePage />
      </TenantProvider>,
    );

    const tabMascotas = await screen.findByRole('button', { name: /Ficha de mascotas/i });
    expect(await screen.findByText('1')).toBeTruthy();
    expect(tabMascotas.textContent).toContain('1');

    fireEvent.click(tabMascotas);

    expect(await screen.findByText('Firulais')).toBeTruthy();
    expect(screen.getByText('EXP-0001')).toBeTruthy();
    // No imprime claves crudas ni peso_kg
    expect(screen.queryByText(/fecha_nacimiento/i)).toBeNull();
    expect(screen.queryByText(/peso_kg/i)).toBeNull();
    expect(screen.queryByLabelText(/Peso \(kg\)/i)).toBeNull();

    // Usa etiquetas legibles y valores formateados
    const resumen = screen.getByText(/Especie: Perro/i).textContent || '';
    expect(resumen).toContain('Sexo: Macho');
    expect(resumen).toContain('Hábitat: Adentro y afuera');
    expect(resumen).toContain('Nacimiento:');
    expect(resumen).not.toContain('2023-05-10');
  });

  it('oculta botones de edición/bloqueo/Ley 81/notas para rol empleado pero mantiene la pestaña de mascotas', async () => {
    useAdminStore.getState().login(
      { id: 'u-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-emp',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'empleado',
          nombreCompleto: 'Dr. Mateo',
        };
      }
      if (path === '/clientes/cli-1') {
        return {
          id: 'cli-1',
          telefonoWhatsapp: '+50761112222',
          nombreCompleto: 'Ana Gómez',
          emailFacturacion: null,
          notasPreferencia: 'Cliente puntual',
          totalAsistencias: 2,
          ausenciasStrikes: 0,
          totalGastado: 40,
          bloqueado: false,
          aceptaMarketing: true,
          createdAt: '2026-01-01T10:00:00.000Z',
        };
      }
      if (path === '/pacientes?clienteId=cli-1') {
        return [];
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <PerfilClientePage />
      </TenantProvider>,
    );

    expect((await screen.findAllByText('Ana Gómez')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: /^Editar$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Bloquear$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ley 81/i })).toBeNull();
    expect(screen.getByText('Ley 81: Autorizado')).toBeTruthy();

    // Notas internas en solo lectura
    fireEvent.click(screen.getByRole('button', { name: /Notas internas/i }));
    expect(await screen.findByText('Cliente puntual')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Guardar notas/i })).toBeNull();

    // Mascotas sigue permitiendo registrar en veterinaria
    fireEvent.click(screen.getByRole('button', { name: /Ficha de mascotas/i }));
    expect(await screen.findByRole('button', { name: /Registrar paciente/i })).toBeTruthy();
  });

  it('permite editar WhatsApp desde la ficha y permite editar otros campos en clientes antiguos con teléfono inválido', async () => {
    let clienteActual = {
      id: 'cli-1',
      telefonoWhatsapp: '1234',
      nombreCompleto: 'Cliente Antiguo',
      emailFacturacion: null,
      notasPreferencia: null,
      totalAsistencias: 1,
      ausenciasStrikes: 0,
      totalGastado: 15,
      bloqueado: false,
      aceptaMarketing: false,
      createdAt: '2026-01-01T10:00:00.000Z',
    };

    mockedFetchApi.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/auth/me') {
        return {
          userId: 'u-admin',
          tenantId: 't-1',
          tenantSlug: 'veterinaria-piloto',
          rol: 'admin',
          nombreCompleto: 'Admin',
        };
      }
      if (path === '/clientes/cli-1' && (!init?.method || init.method === 'GET')) {
        return clienteActual;
      }
      if (path === '/clientes/cli-1' && init?.method === 'PATCH') {
        const body = JSON.parse(init.body as string);
        clienteActual = { ...clienteActual, ...body };
        return clienteActual;
      }
      if (path === '/pacientes?clienteId=cli-1') {
        return [];
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <PerfilClientePage />
      </TenantProvider>,
    );

    expect((await screen.findAllByText('Cliente Antiguo')).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /^Editar$/i }));

    // 1. Cambia solo el nombre conservando el teléfono antiguo inválido -> no debe bloquearse ni enviar telefonoWhatsapp
    const inputNombre = screen.getByLabelText(/Nombre completo/i);
    fireEvent.change(inputNombre, { target: { value: 'Cliente Antiguo Renombrado' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));

    expect((await screen.findAllByText('Cliente Antiguo Renombrado')).length).toBeGreaterThanOrEqual(1);
    const patch1 = mockedFetchApi.mock.calls.find(
      (c) => c[0] === '/clientes/cli-1' && c[1]?.method === 'PATCH',
    );
    expect(JSON.parse(patch1?.[1]?.body as string)).not.toHaveProperty('telefonoWhatsapp');

    // 2. Si ahora modifica el teléfono a uno inválido -> rechaza con mensaje claro
    fireEvent.click(screen.getByRole('button', { name: /^Editar$/i }));
    const inputTelefono = screen.getByLabelText(/WhatsApp \/ Teléfono/i);
    fireEvent.change(inputTelefono, { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));

    expect(await screen.findByText(/Verifica el número ingresado/i)).toBeTruthy();

    // 3. Modifica a un teléfono válido -> envía telefonoWhatsapp normalizado en E.164 en PATCH y genera wa.me con 507
    fireEvent.change(inputTelefono, { target: { value: '61234567' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));

    expect((await screen.findAllByText('+50761234567')).length).toBeGreaterThanOrEqual(1);
    const waLink = screen.getByRole('link', { name: /\+50761234567/i });
    expect(waLink.getAttribute('href')).toBe('https://wa.me/50761234567');
  });
});
