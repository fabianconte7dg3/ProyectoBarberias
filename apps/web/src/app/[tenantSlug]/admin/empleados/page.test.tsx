import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminEmpleadosPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';
import { useAdminStore } from '@/lib/adminStore';

let mockedRol: 'admin' | 'empleado' | 'recepcion' = 'admin';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({
    currentUser: { id: 'admin-1', nombreCompleto: 'Admin Demo', rol: mockedRol },
    isChecking: false,
    isAuthorized: true,
  }),
}));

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

const staffFixture = [
  {
    id: 'admin-1',
    nombreCompleto: 'Admin Demo',
    email: 'admin@demo.test',
    rol: 'admin',
    activo: true,
    recibeReservas: true,
  },
  {
    id: 'emp-1',
    nombreCompleto: 'Carlos Barbero',
    rol: 'empleado',
    porcentajeComision: '50',
    porcentajeComisionProducto: '10',
    activo: true,
    recibeReservas: false,
  },
  {
    id: 'rec-1',
    nombreCompleto: 'Ana Recepción',
    rol: 'recepcion',
    activo: true,
    recibeReservas: true,
  },
];

describe('AdminEmpleadosPage - interruptor Recibe reservas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedRol = 'admin';
  });

  afterEach(() => cleanup());

  it('muestra interruptor con Activado/Apagado para admin y empleado, y — para recepción', async () => {
    mockedFetchApi.mockResolvedValueOnce(staffFixture);

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    const switchAdmin = await screen.findByRole('switch', {
      name: 'Recibe reservas: Admin Demo',
    });
    const switchEmp = screen.getByRole('switch', {
      name: 'Recibe reservas: Carlos Barbero',
    });

    expect(switchAdmin.getAttribute('aria-checked')).toBe('true');
    expect(switchEmp.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('switch', { name: /Ana Recepción/i })).toBeNull();
    expect(screen.getByText('Activado')).toBeTruthy();
    expect(screen.getByText('Apagado')).toBeTruthy();
  });

  it('actualiza de inmediato, deshabilita mientras guarda, y revierte con aviso si falla', async () => {
    let resolvePatch!: () => void;
    let rejectPatch!: (err: Error) => void;

    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/usuarios') return staffFixture;
      if (path === '/usuarios/admin-1/disponibilidad') {
        return new Promise((resolve) => {
          resolvePatch = () => resolve({ success: true, id: 'admin-1', recibeReservas: false });
        });
      }
      if (path === '/usuarios/emp-1/disponibilidad') {
        return new Promise((_resolve, reject) => {
          rejectPatch = reject;
        });
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    const switchAdmin = (await screen.findByRole('switch', {
      name: 'Recibe reservas: Admin Demo',
    })) as HTMLButtonElement;
    const switchEmp = screen.getByRole('switch', {
      name: 'Recibe reservas: Carlos Barbero',
    }) as HTMLButtonElement;

    // 1. Apagar admin: cambio optimista inmediato y disabled mientras guarda
    fireEvent.click(switchAdmin);
    expect(switchAdmin.getAttribute('aria-checked')).toBe('false');
    expect(switchAdmin.getAttribute('aria-disabled') ?? (switchAdmin.disabled ? 'true' : null)).toBe('true');
    expect(mockedFetchApi).toHaveBeenCalledWith('/usuarios/admin-1/disponibilidad', {
      method: 'PATCH',
      body: JSON.stringify({ recibeReservas: false }),
    });

    resolvePatch();
    await waitFor(() => {
      expect(switchAdmin.getAttribute('aria-disabled')).not.toBe('true');
    });

    // 2. Fallo al encender emp-1: revierte a false y muestra alerta
    fireEvent.click(switchEmp);
    expect(switchEmp.getAttribute('aria-checked')).toBe('true');

    rejectPatch(new Error('Fallo de red'));
    await waitFor(() => {
      expect(switchEmp.getAttribute('aria-checked')).toBe('false');
    });
    expect(screen.getByText('Fallo de red')).toBeTruthy();
  });

  it('deshabilita los interruptores cuando el usuario actual no tiene rol admin', async () => {
    mockedRol = 'recepcion';
    mockedFetchApi.mockResolvedValueOnce(staffFixture);

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    const switchAdmin = await screen.findByRole('switch', {
      name: 'Recibe reservas: Admin Demo',
    });
    const switchEmp = screen.getByRole('switch', {
      name: 'Recibe reservas: Carlos Barbero',
    });

    expect(switchAdmin.getAttribute('aria-disabled')).toBe('true');
    expect(switchEmp.getAttribute('aria-disabled')).toBe('true');

    // Al hacer clic estando deshabilitado no dispara PATCH
    fireEvent.click(switchAdmin);
    expect(mockedFetchApi).not.toHaveBeenCalledWith(
      '/usuarios/admin-1/disponibilidad',
      expect.anything(),
    );
  });

  it('muestra aviso "Sin horario: no recibe reservas en línea" solo para usuarios activos con Reservas activado y tieneHorarioEfectivo=false, sin peticiones extra de horarios', async () => {
    mockedFetchApi.mockImplementation(async (path: string) => {
      if (path === '/usuarios') {
        return [
          {
            id: 'admin-1',
            nombreCompleto: 'Admin Sin Horario',
            email: 'admin@demo.test',
            rol: 'admin',
            activo: true,
            recibeReservas: true,
            tieneHorarioEfectivo: false,
          },
          {
            id: 'emp-con-propio',
            nombreCompleto: 'Carlos Con Propio',
            rol: 'empleado',
            activo: true,
            recibeReservas: true,
            tieneHorarioEfectivo: true,
          },
          {
            id: 'emp-apagado',
            nombreCompleto: 'Luis Apagado',
            rol: 'empleado',
            activo: true,
            recibeReservas: false,
            tieneHorarioEfectivo: false,
          },
          {
            id: 'emp-inactivo',
            nombreCompleto: 'Pendiente PIN',
            rol: 'empleado',
            activo: false,
            recibeReservas: true,
            tieneHorarioEfectivo: false,
          },
        ];
      }
      return [];
    });

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    const avisos = await screen.findAllByText('Sin horario: no recibe reservas en línea');
    expect(avisos).toHaveLength(1);
    expect(mockedFetchApi).toHaveBeenCalledTimes(1);
    expect(mockedFetchApi).toHaveBeenCalledWith('/usuarios');
  });
});

describe('AdminEmpleadosPage - idoneidad', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedRol = 'admin';
  });

  afterEach(() => cleanup());

  it('en veterinaria el admin guarda el número de idoneidad', async () => {
    mockedFetchApi.mockResolvedValue(staffFixture);

    render(
      <TenantProvider tenant={{ ...tenantDemo, industria: 'veterinaria' }}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    fireEvent.click(
      await screen.findByRole('button', { name: 'Número de idoneidad de Carlos Barbero' }),
    );
    fireEvent.change(await screen.findByLabelText('Número de idoneidad'), {
      target: { value: ' MV-55 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar idoneidad' }));

    await waitFor(() =>
      expect(mockedFetchApi).toHaveBeenCalledWith('/usuarios/emp-1/registro-profesional', {
        method: 'PATCH',
        body: JSON.stringify({ registroProfesional: 'MV-55' }),
      }),
    );
  });
});

describe('AdminEmpleadosPage - modo soporte', () => {
  afterEach(() => {
    cleanup();
    useAdminStore.setState({ impersonation: null });
  });

  it.each([false, true])('accesos deshabilitados con explicación: %s', async (soporte) => {
    mockedRol = 'admin';
    useAdminStore.setState({
      impersonation: soporte ? { active: true, superAdminEmail: 'a@b.c' } : null,
    });
    mockedFetchApi.mockResolvedValue(staffFixture);

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminEmpleadosPage />
      </TenantProvider>,
    );

    const botones = [
      ...(await screen.findAllByRole('button', { name: /Resetear PIN/ })),
      screen.getByRole('button', { name: /Invitar Barbero/ }),
    ] as HTMLButtonElement[];
    expect(botones.map((b) => b.disabled)).toEqual(botones.map(() => soporte));
    expect(screen.queryByText(/En modo soporte/) !== null).toBe(soporte);
  });
});
