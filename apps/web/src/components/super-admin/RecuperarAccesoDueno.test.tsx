import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { RecuperarAccesoDueno } from './RecuperarAccesoDueno';
import { ToastProvider } from '@/components/ui/toast';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({ fetchApi: vi.fn() }));

const mockedFetchApi = vi.mocked(fetchApi);
const url = 'http://localhost:3000/demo/activar-admin?token=rec_abc';

function renderBoton() {
  return render(
    <ToastProvider>
      <RecuperarAccesoDueno tenantId="t-1" nombreComercial="Demo" />
    </ToastProvider>,
  );
}

async function generar() {
  fireEvent.click(screen.getByRole('button', { name: 'Recuperar acceso del dueño' }));
  expect(mockedFetchApi).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Generar enlace' }));
  await screen.findByDisplayValue(url);
}

describe('RecuperarAccesoDueno', () => {
  afterEach(() => {
    cleanup();
    mockedFetchApi.mockReset();
  });

  it('pide confirmación, muestra el enlace y abre WhatsApp sin destinatario', async () => {
    mockedFetchApi.mockResolvedValue({ activationUrl: url, adminNombre: 'Ana', adminEmail: null });
    renderBoton();

    await generar();

    await waitFor(() =>
      expect(mockedFetchApi).toHaveBeenCalledWith('/super-admin/tenants/t-1/recuperar-admin', {
        method: 'POST',
      }),
    );
    const enlace = screen.getByRole('link', { name: 'Elegir contacto en WhatsApp' });
    expect(enlace.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});
