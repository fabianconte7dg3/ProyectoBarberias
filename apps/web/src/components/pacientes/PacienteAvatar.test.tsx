import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PacienteAvatar, PacienteAvatarAuth } from './PacienteAvatar';
import { fetchApiBlob } from '@/lib/api';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, fetchApiBlob: vi.fn() };
});

const mockedBlob = vi.mocked(fetchApiBlob);

describe('PacienteAvatar', () => {
  let revoke: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedBlob.mockReset();
    revoke = vi.fn();
    URL.createObjectURL = vi.fn(() => 'blob:foto-1');
    URL.revokeObjectURL = revoke as unknown as typeof URL.revokeObjectURL;
  });
  afterEach(() => cleanup());

  it('sin src muestra la huella (sin imagen)', () => {
    const { container } = render(<PacienteAvatar nombre="Luna" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('si la imagen falla vuelve a la huella', () => {
    const { container } = render(<PacienteAvatar src="http://x/foto" nombre="Luna" />);
    fireEvent.error(screen.getByRole('img', { name: 'Foto de Luna' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('carga la foto autenticada como blob y libera el object URL al desmontar', async () => {
    mockedBlob.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    const { unmount } = render(<PacienteAvatarAuth pacienteId="p1" nombre="Luna" />);
    const img = await screen.findByRole('img', { name: 'Foto de Luna' });
    expect(img.getAttribute('src')).toBe('blob:foto-1');
    expect(mockedBlob).toHaveBeenCalledWith('/pacientes/p1/foto');
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:foto-1');
  });

  it('204 (sin foto) o error muestran huella; tieneFoto=false no hace petición', async () => {
    mockedBlob.mockResolvedValueOnce(null);
    render(<PacienteAvatarAuth pacienteId="p1" />);
    await waitFor(() => expect(mockedBlob).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('img')).toBeNull();
    cleanup();

    mockedBlob.mockReset();
    render(<PacienteAvatarAuth pacienteId="p2" tieneFoto={false} />);
    expect(mockedBlob).not.toHaveBeenCalled();
  });
});
