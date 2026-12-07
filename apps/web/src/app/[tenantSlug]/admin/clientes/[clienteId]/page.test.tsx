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
});
