import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import ActivarPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { ApiError, fetchPublic } from '@/lib/api';

const pushMock = vi.fn();
let currentSearchParams = new URLSearchParams('token=token-staff-valido');

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'barberia-demo' }),
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchPublic: vi.fn(),
  };
});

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
      <ActivarPage />
    </TenantProvider>,
  );
}

describe('ActivarPage (staff PIN)', () => {
  beforeEach(() => {
    pushMock.mockReset();
    mockedFetchPublic.mockReset();
    currentSearchParams = new URLSearchParams('token=token-staff-valido');
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra estado de carga mientras verifica y luego el formulario de PIN si el token es válido; tras activar con éxito no muestra el aviso', async () => {
    let resolverVerificacion!: (value: { valido: boolean }) => void;
    mockedFetchPublic.mockReturnValueOnce(
      new Promise<{ valido: boolean }>((resolve) => {
        resolverVerificacion = resolve;
      }),
    );

    renderPage();

    expect(screen.queryByText(/Verificando enlace de activación/i)).not.toBeNull();
    expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(0);

    resolverVerificacion({ valido: true });

    await waitFor(() => {
      expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(2);
    });

    expect(mockedFetchPublic).toHaveBeenCalledWith('/usuarios/activacion/verificar', {
      method: 'POST',
      body: JSON.stringify({ token: 'token-staff-valido' }),
    });

    mockedFetchPublic.mockResolvedValueOnce({ message: 'Cuenta activada exitosamente' });
    const inputs = screen.getAllByPlaceholderText('••••');
    fireEvent.change(inputs[0], { target: { value: '1234' } });
    fireEvent.change(inputs[1], { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Activar mi Cuenta/i }));

    await waitFor(() => {
      expect(screen.queryByText(/¡Cuenta Activada!/i)).not.toBeNull();
    });
    expect(screen.queryByText(/Este enlace no es válido, ya se usó o venció/i)).toBeNull();
  });

  it('muestra el aviso y botón a inicio de sesión cuando el token es inválido o venció', async () => {
    mockedFetchPublic.mockResolvedValueOnce({ valido: false });

    renderPage();

    await waitFor(() => {
      expect(screen.queryByText('Este enlace no es válido, ya se usó o venció')).not.toBeNull();
    });

    expect(screen.queryByText(/Pide un nuevo enlace/i)).not.toBeNull();
    expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Ir a Iniciar Sesión/i }));
    expect(pushMock).toHaveBeenCalledWith('/barberia-demo/admin/login');
  });

  it('muestra el aviso sin consultar el endpoint cuando no hay token en la URL', async () => {
    currentSearchParams = new URLSearchParams();

    renderPage();

    expect(screen.queryByText('Este enlace no es válido, ya se usó o venció')).not.toBeNull();
    expect(mockedFetchPublic).not.toHaveBeenCalled();
    expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Ir a Iniciar Sesión/i }));
    expect(pushMock).toHaveBeenCalledWith('/barberia-demo/admin/login');
  });

  it('muestra el formulario como respaldo si la verificación falla por red o 429', async () => {
    mockedFetchPublic.mockRejectedValueOnce(new ApiError('Demasiadas peticiones', 429));

    renderPage();

    await waitFor(() => {
      expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(2);
    });
    expect(screen.queryByText('Este enlace ya se usó o venció')).toBeNull();

    cleanup();
    mockedFetchPublic.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    renderPage();

    await waitFor(() => {
      expect(screen.queryAllByPlaceholderText('••••')).toHaveLength(2);
    });
    expect(screen.queryByText('Este enlace ya se usó o venció')).toBeNull();
  });
});
