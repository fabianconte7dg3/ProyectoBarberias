import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import ActivarAdminPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { ApiError, fetchApi, fetchPublic } from '@/lib/api';

const pushMock = vi.fn();
let currentSearchParams = new URLSearchParams('token=token-valido');

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchApi: vi.fn(),
    fetchPublic: vi.fn(),
  };
});

const mockedFetchApi = vi.mocked(fetchApi);
const mockedFetchPublic = vi.mocked(fetchPublic);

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

function renderPage() {
  return render(
    <TenantProvider tenant={tenantDemo}>
      <ActivarAdminPage />
    </TenantProvider>,
  );
}

describe('ActivarAdminPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    mockedFetchPublic.mockReset();
    currentSearchParams = new URLSearchParams('token=token-valido');
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra estado de carga mientras verifica y luego muestra el formulario si el token es válido; tras activar con éxito no muestra el aviso', async () => {
    let resolverVerificacion!: (value: { valido: boolean }) => void;
    mockedFetchPublic.mockReturnValueOnce(
      new Promise<{ valido: boolean }>((resolve) => {
        resolverVerificacion = resolve;
      }),
    );

    renderPage();

    await waitFor(() => {
      expect(screen.queryByText(/Verificando enlace de activación/i)).not.toBeNull();
    });
    expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).toBeNull();

    resolverVerificacion({ valido: true });

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).not.toBeNull();
    });

    expect(mockedFetchPublic).toHaveBeenCalledWith('/usuarios/activacion/verificar', {
      method: 'POST',
      body: JSON.stringify({ token: 'token-valido' }),
    });

    mockedFetchApi.mockResolvedValueOnce({ message: 'Cuenta activada' });
    fireEvent.change(screen.getByPlaceholderText('Mínimo 8 caracteres'), {
      target: { value: 'ClaveSegura123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Repite tu contraseña'), {
      target: { value: 'ClaveSegura123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Establecer Contraseña y Activar/i }));

    await waitFor(() => {
      expect(screen.queryByText(/¡Cuenta Activada con Éxito!/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este enlace no es válido, ya se usó o venció/i)).toBeNull();
  });

  it('muestra el aviso y botón al login de administración cuando el token es inválido o venció', async () => {
    mockedFetchPublic.mockResolvedValueOnce({ valido: false });

    renderPage();

    await waitFor(() => {
      expect(screen.queryByText('Este enlace no es válido, ya se usó o venció')).not.toBeNull();
    });

    expect(screen.queryByText(/Pide un nuevo enlace/i)).not.toBeNull();
    expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Ir al Login de Administración/i }));
    expect(pushMock).toHaveBeenCalledWith('/barberia-demo/admin/login');
  });

  it('muestra el aviso sin consultar el endpoint cuando no hay token en la URL', async () => {
    currentSearchParams = new URLSearchParams();

    renderPage();

    await waitFor(() => {
      expect(screen.queryByText('Este enlace no es válido, ya se usó o venció')).not.toBeNull();
    });

    expect(mockedFetchPublic).not.toHaveBeenCalled();
    expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ir al Login de Administración/i }));
    expect(pushMock).toHaveBeenCalledWith('/barberia-demo/admin/login');
  });

  it('con un enlace de recuperación pide una contraseña nueva, no una activación', async () => {
    currentSearchParams = new URLSearchParams('token=rec_abc');
    mockedFetchPublic.mockResolvedValueOnce({ valido: true });

    renderPage();

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Guardar Nueva Contraseña' })).not.toBeNull();
    });
    expect(screen.queryByText('Crea tu Nueva Contraseña')).not.toBeNull();
    expect(screen.queryByText('Activa tu Cuenta de Administrador')).toBeNull();
  });

  it('muestra el formulario como respaldo si la verificación falla por red o 429', async () => {
    mockedFetchPublic.mockRejectedValueOnce(new ApiError('Demasiadas peticiones', 429));

    renderPage();

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).not.toBeNull();
    });
    expect(screen.queryByText('Este enlace ya se usó o venció')).toBeNull();

    cleanup();
    mockedFetchPublic.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    renderPage();

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Mínimo 8 caracteres')).not.toBeNull();
    });
    expect(screen.queryByText('Este enlace ya se usó o venció')).toBeNull();
  });
});
