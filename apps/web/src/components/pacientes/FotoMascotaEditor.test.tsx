import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FotoMascotaEditor } from './FotoMascotaEditor';
import { fetchApi, fetchApiBlob, fetchApiForm } from '@/lib/api';
import { prepararFotoMascota, FotoNoLegibleError } from '@/lib/foto-mascota';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, fetchApi: vi.fn(), fetchApiBlob: vi.fn(), fetchApiForm: vi.fn() };
});
vi.mock('@/lib/foto-mascota', async () => {
  const actual = await vi.importActual<typeof import('@/lib/foto-mascota')>('@/lib/foto-mascota');
  return { ...actual, prepararFotoMascota: vi.fn() };
});

describe('FotoMascotaEditor', () => {
  const onCambio = vi.fn();

  beforeEach(() => {
    vi.mocked(fetchApi).mockReset();
    vi.mocked(fetchApiForm).mockReset();
    vi.mocked(fetchApiBlob).mockReset().mockResolvedValue(null);
    vi.mocked(prepararFotoMascota).mockReset();
    onCambio.mockReset();
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => cleanup());

  const montar = (extra: Partial<React.ComponentProps<typeof FotoMascotaEditor>> = {}) =>
    render(
      <FotoMascotaEditor pacienteId="p1" nombre="Luna" activo tieneFoto={false} onCambio={onCambio} {...extra} />,
    );

  it('cámara con capture=environment y galería sin capture', () => {
    montar();
    expect(screen.getByTestId('foto-input-camara').getAttribute('capture')).toBe('environment');
    expect(screen.getByTestId('foto-input-galeria').hasAttribute('capture')).toBe(false);
    expect(screen.getByTestId('foto-input-galeria').getAttribute('accept')).toBe('image/*');
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
  });

  it('procesa y sube la foto como multipart y notifica el cambio', async () => {
    vi.mocked(prepararFotoMascota).mockResolvedValue(new Blob(['jpg'], { type: 'image/jpeg' }));
    vi.mocked(fetchApiForm).mockResolvedValue({ tieneFoto: true });
    montar();
    fireEvent.change(screen.getByTestId('foto-input-galeria'), {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(onCambio).toHaveBeenCalledWith(true));
    const [url, body, metodo] = vi.mocked(fetchApiForm).mock.calls[0];
    expect(url).toBe('/pacientes/p1/foto');
    expect((body as FormData).get('file')).toBeInstanceOf(Blob);
    expect(metodo).toBe('PUT');
  });

  it('muestra error claro si el archivo no es legible y no sube nada', async () => {
    vi.mocked(prepararFotoMascota).mockRejectedValue(new FotoNoLegibleError());
    montar();
    fireEvent.change(screen.getByTestId('foto-input-camara'), {
      target: { files: [new File(['x'], 'a.heic')] },
    });
    expect(await screen.findByText(/No se pudo leer la imagen/)).toBeTruthy();
    expect(fetchApiForm).not.toHaveBeenCalled();
    expect(onCambio).not.toHaveBeenCalled();
  });

  it('muestra el error del servidor al fallar la subida', async () => {
    vi.mocked(prepararFotoMascota).mockResolvedValue(new Blob(['jpg'], { type: 'image/jpeg' }));
    vi.mocked(fetchApiForm).mockRejectedValue(new Error('La imagen supera el máximo de 300 KB.'));
    montar();
    fireEvent.change(screen.getByTestId('foto-input-galeria'), {
      target: { files: [new File(['x'], 'a.jpg')] },
    });
    expect(await screen.findByText(/supera el máximo/)).toBeTruthy();
  });

  it('Quitar pide confirmación y luego hace DELETE', async () => {
    vi.mocked(fetchApi).mockResolvedValue({ tieneFoto: false });
    montar({ tieneFoto: true });
    fireEvent.click(screen.getByRole('button', { name: /Quitar/ }));
    expect(fetchApi).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar foto' }));
    await waitFor(() => expect(onCambio).toHaveBeenCalledWith(false));
    expect(fetchApi).toHaveBeenCalledWith('/pacientes/p1/foto', { method: 'DELETE' });
  });

  it('mascota inactiva: sin acciones', () => {
    montar({ activo: false, tieneFoto: true });
    expect(screen.queryByRole('button', { name: /Tomar foto/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Elegir de la galería/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
    expect(screen.getByText(/Mascota inactiva/)).toBeTruthy();
  });
});
