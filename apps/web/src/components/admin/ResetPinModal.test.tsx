import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { ResetPinModal } from './ResetPinModal';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

describe('ResetPinModal', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('no cierra durante el envío y al cerrar tras éxito por Escape/X llama a onSuccess', async () => {
    let resolveReset!: (value: { message: string }) => void;
    mockedFetchApi.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReset = resolve;
        }),
    );

    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(
      <ResetPinModal
        isOpen={true}
        usuario={{ id: 'u-1', nombreCompleto: 'Carlos Ruiz' }}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );

    const inputs = screen.getAllByPlaceholderText('••••');
    fireEvent.change(inputs[0], { target: { value: '1234' } });
    fireEvent.change(inputs[1], { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Resetear PIN/i }));

    // Durante envío: no se permite cerrar
    const cancelBtn = screen.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cerrar diálogo' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    resolveReset({ message: 'PIN actualizado' });

    await waitFor(() => {
      expect(screen.queryByText('PIN actualizado')).not.toBeNull();
    });

    // Cerrar por Escape tras éxito debe invocar onSuccess
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
