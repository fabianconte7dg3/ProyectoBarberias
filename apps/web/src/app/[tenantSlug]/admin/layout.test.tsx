import React, { useEffect } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { createJSONStorage } from 'zustand/middleware';
import AdminLayout from './layout';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { ApiError, fetchApi, setActiveAdminTenantSlug } from '@/lib/api';

const pushMock = vi.fn();
let currentTenantSlug = 'veterinaria-piloto';
let currentPathname = '/veterinaria-piloto/admin/mi-silla';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: currentTenantSlug }),
  usePathname: () => currentPathname,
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
  telefonoNegocio: null,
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

describe('AdminLayout y AdminSidebar (aislamiento entre negocios)', () => {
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
    currentTenantSlug = 'veterinaria-piloto';
    currentPathname = '/veterinaria-piloto/admin/mi-silla';
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    setActiveAdminTenantSlug(null);
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
  });

  afterEach(() => {
    cleanup();
    setActiveAdminTenantSlug(null);
  });

  it('no renderiza sidebar ni hijos ni dispara peticiones de datos si la sesión es de otro negocio', async () => {
    useAdminStore.getState().login(
      { id: 'qa-u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
      { active: true, superAdminEmail: 'soporte@volumetrixpa.com' },
    );

    mockedFetchApi.mockResolvedValueOnce({
      userId: 'qa-u1',
      tenantId: 't-qa',
      tenantSlug: 'qa-test',
      rol: 'empleado',
      nombreCompleto: 'Barbero QA',
      imp: true,
      impByEmail: 'soporte@volumetrixpa.com',
    });

    const onChildDataFetch = vi.fn();
    function ChildProbe() {
      useEffect(() => {
        onChildDataFetch();
      }, []);
      return <div>Contenido Mi Silla Secreto</div>;
    }

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminLayout>
          <ChildProbe />
        </AdminLayout>
      </TenantProvider>,
    );

    // Antes y después de resolver /auth/me: cero parpadeo de datos/nombre/impersonación ajenos
    expect(screen.queryByText('Barbero QA')).toBeNull();
    expect(screen.queryByText(/Contenido Mi Silla Secreto/i)).toBeNull();
    expect(screen.queryByText(/Operando por impersonación/i)).toBeNull();

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/veterinaria-piloto/admin/login');
    });

    expect(onChildDataFetch).not.toHaveBeenCalled();
    expect(screen.queryByText('Barbero QA')).toBeNull();
    expect(screen.queryByText(/Contenido Mi Silla Secreto/i)).toBeNull();
    expect(useAdminStore.getState().tenantSlug).toBe('qa-test');
  });

  it('AdminSidebar no muestra usuario ni links de rol de otro tenant aunque el store tenga caché', () => {
    useAdminStore.getState().login(
      { id: 'qa-u1', nombreCompleto: 'Barbero QA', rol: 'empleado' },
      'qa-test',
    );

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminSidebar />
      </TenantProvider>,
    );

    expect(screen.queryByText('Barbero QA')).toBeNull();
    expect(screen.queryByRole('button', { name: /Mi silla|Mi turno/i })).toBeNull();
  });

  it('muestra estado de error con botón Reintentar ante 500/429/red sin verificación previa y recupera al reintentar', async () => {
    mockedFetchApi
      .mockRejectedValueOnce(new ApiError('Error interno de servidor', 500))
      .mockResolvedValueOnce({
        userId: 'v1',
        tenantId: 't-vet',
        tenantSlug: 'veterinaria-piloto',
        rol: 'admin',
        nombreCompleto: 'Dra. Sofía',
      });

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminLayout>
          <div>Panel Verificado Vet</div>
        </AdminLayout>
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/No se pudo verificar la sesión/i)).not.toBeNull();
    });

    expect(screen.queryByText('Verificando sesión...')).toBeNull();
    expect(screen.queryByText('Panel Verificado Vet')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.queryByText('Panel Verificado Vet')).not.toBeNull();
    });
    expect(mockedFetchApi).toHaveBeenCalledTimes(2);
  });

  it('AdminSidebar muestra nombre del negocio, grupos por rol, Reportes en vez de Dashboard/Finanzas y navegación móvil con Más', () => {
    useAdminStore.getState().login(
      { id: 'v-admin', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
      'veterinaria-piloto',
    );

    render(
      <TenantProvider tenant={tenantVet}>
        <AdminSidebar />
      </TenantProvider>,
    );

    expect(screen.queryAllByText('Veterinaria Piloto').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Volumetrix')).toBeNull();

    // Grupos y rutas de admin
    expect(screen.queryByText('Hoy')).not.toBeNull();
    expect(screen.queryByText('Negocio')).not.toBeNull();
    expect(screen.queryByText('Administración')).not.toBeNull();
    expect(screen.queryAllByRole('button', { name: 'Reportes' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Veterinarios' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Consultas' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Historial clínico' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Dashboard' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finanzas' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mi silla|Mi turno/i })).toBeNull();

    // Navegación inferior en móvil con "Más" que abre el menú completo
    const moreBtn = screen.getByRole('button', { name: /Más/i });
    expect(screen.queryByRole('dialog', { name: 'Menú completo' })).toBeNull();
    fireEvent.click(moreBtn);
    expect(screen.queryByRole('dialog', { name: 'Menú completo' })).not.toBeNull();
  });

  it('AdminSidebar respeta permisos de empleado y usa terminología e ícono por industria', () => {
    useAdminStore.getState().login(
      { id: 'v-emp', nombreCompleto: 'Dr. Mateo', rol: 'empleado' },
      'veterinaria-piloto',
    );

    const { container, rerender } = render(
      <TenantProvider tenant={tenantVet}>
        <AdminSidebar />
      </TenantProvider>,
    );

    expect(screen.queryAllByRole('button', { name: /Mi turno/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: /Mi silla/i })).toBeNull();
    expect(container.querySelector('.lucide-armchair')).toBeNull();
    expect(container.querySelector('.lucide-scissors')).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Agenda$/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByRole('button', { name: 'Clientes' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Caja' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reportes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Configuración' })).toBeNull();

    useAdminStore.getState().login(
      { id: 'v-admin', nombreCompleto: 'Dra. Sofía', rol: 'admin' },
      'veterinaria-piloto',
    );
    rerender(
      <TenantProvider tenant={tenantVet}>
        <AdminSidebar />
      </TenantProvider>,
    );
    expect(container.querySelector('.lucide-paw-print')).not.toBeNull();
    expect(container.querySelector('.lucide-scissors')).toBeNull();

    const tenantBarberia: TenantPublica = {
      ...tenantVet,
      nombreComercial: 'Barbería Piloto',
      slug: 'veterinaria-piloto',
      industria: 'barberia',
      terminologiaEmpleado: 'Barbero',
      terminologiaServicio: 'Servicio',
      terminologiaCliente: 'Cliente',
    };
    useAdminStore.getState().login(
      { id: 'b-emp', nombreCompleto: 'Carlos', rol: 'empleado' },
      'veterinaria-piloto',
    );
    rerender(
      <TenantProvider tenant={tenantBarberia}>
        <AdminSidebar />
      </TenantProvider>,
    );
    expect(screen.queryAllByRole('button', { name: /Mi silla/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByRole('button', { name: 'Clientes' }).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector('.lucide-armchair')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Pacientes' })).toBeNull();
  });

  it('AdminSidebar muestra Pacientes para admin, empleado y recepcion solo en veterinaria', () => {
    for (const rol of ['admin', 'empleado', 'recepcion'] as const) {
      useAdminStore.getState().login(
        { id: `u-${rol}`, nombreCompleto: `Usuario ${rol}`, rol },
        'veterinaria-piloto',
      );
      const { unmount } = render(
        <TenantProvider tenant={tenantVet}>
          <AdminSidebar />
        </TenantProvider>,
      );
      // Aparece tanto en el sidebar desktop como en la barra inferior móvil
      expect(screen.queryAllByRole('button', { name: 'Pacientes' }).length).toBe(2);
      unmount();
    }

    useAdminStore.getState().login(
      { id: 'u-med', nombreCompleto: 'Dra. Med', rol: 'admin' },
      'veterinaria-piloto',
    );
    render(
      <TenantProvider tenant={{ ...tenantVet, industria: 'clinica_medica' }}>
        <AdminSidebar />
      </TenantProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Pacientes' })).toBeNull();
  });
});
