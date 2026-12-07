import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { InviteEmpleadoModal } from './InviteEmpleadoModal';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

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

describe('InviteEmpleadoModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('no cierra durante el envío y al cerrar tras éxito por X o Escape llama a onSuccess', async () => {
    let resolveInvite!: (value: { message: string; activationToken: string }) => void;
    mockedFetchApi.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInvite = resolve;
        }),
    );

    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(
      <TenantProvider tenant={tenantDemo}>
        <InviteEmpleadoModal
          isOpen={true}
          tenantSlug="barberia-demo"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </TenantProvider>,
    );

    fireEvent.change(screen.getByPlaceholderText(/Mateo Gómez/i), {
      target: { value: 'Mateo Gómez' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Generar Invitación/i }));

    // Mientras está enviando: botón Cancelar deshabilitado, botón X oculto y Escape no cierra
    const cancelBtn = screen.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cerrar diálogo' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    // Resuelve con éxito
    resolveInvite({ message: 'ok', activationToken: 'tok-123' });

    await waitFor(() => {
      expect(screen.queryByText(/Invitación creada con éxito/i)).not.toBeNull();
    });

    // Cerrar con la X después de éxito debe llamar a onSuccess y onClose
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
