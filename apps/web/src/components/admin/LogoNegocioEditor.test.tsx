import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LogoNegocioEditor } from './LogoNegocioEditor';
import { ApiError, fetchApi, fetchApiForm } from '@/lib/api';
import { LogoNoValidoError, prepararLogo } from '@/lib/logo-negocio';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, fetchApi: vi.fn(), fetchApiForm: vi.fn() };
});
vi.mock('@/lib/logo-negocio', async () => {
  const actual = await vi.importActual<typeof import('@/lib/logo-negocio')>('@/lib/logo-negocio');
  return { ...actual, prepararLogo: vi.fn() };
});

describe('LogoNegocioEditor', () => {
  const onCambio = vi.fn();
  const onExterno = vi.fn();

  beforeEach(() => {
    vi.mocked(fetchApi).mockReset();
    vi.mocked(fetchApiForm).mockReset();
    vi.mocked(prepararLogo).mockReset();
    onCambio.mockReset();
    onExterno.mockReset();
  });
  afterEach(() => cleanup());

  const montar = (extra: Partial<React.ComponentProps<typeof LogoNegocioEditor>> = {}) =>
    render(
      <LogoNegocioEditor
        logoArchivoUrl={null}
        logoUrlExterno=""
        onLogoUrlExternoChange={onExterno}
        onCambio={onCambio}
        {...extra}
      />,
    );

  const elegir = (file: File) =>
    fireEvent.change(screen.getByTestId('logo-input-archivo'), { target: { files: [file] } });

  it('sin logo: botón Subir logo, sin Quitar, input solo PNG/JPG y enlace plegado', () => {
    montar();
    expect(screen.getByRole('button', { name: /Subir logo/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Quitar logo/ })).toBeNull();
    const accept = screen.getByTestId('logo-input-archivo').getAttribute('accept') ?? '';
    expect(accept).toContain('.png');
    expect(accept).not.toContain('svg');
    const detalles = screen.getByText('Usar un enlace en vez de un archivo').closest('details');
    expect(detalles?.hasAttribute('open')).toBe(false);
  });

  it('procesa, sube como multipart PUT y notifica la nueva ruta', async () => {
    vi.mocked(prepararLogo).mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }), nombre: 'logo.png' });
    vi.mocked(fetchApiForm).mockResolvedValue({ logoArchivoUrl: '/tenants/publico/demo/logo?v=5' });
    montar();
    elegir(new File(['x'], 'a.png', { type: 'image/png' }));
    await waitFor(() => expect(onCambio).toHaveBeenCalledWith('/tenants/publico/demo/logo?v=5'));
    const [url, body, metodo] = vi.mocked(fetchApiForm).mock.calls[0];
    expect(url).toBe('/usuarios/configuracion/logo');
    expect((body as FormData).get('file')).toBeInstanceOf(Blob);
    expect(metodo).toBe('PUT');
  });

  it('muestra «Procesando» mientras sube', async () => {
    let resolver: (v: unknown) => void = () => {};
    vi.mocked(prepararLogo).mockResolvedValue({ blob: new Blob(['p']), nombre: 'logo.png' });
    vi.mocked(fetchApiForm).mockReturnValue(new Promise((r) => (resolver = r)) as never);
    montar();
    elegir(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    resolver({ logoArchivoUrl: '/x' });
    await waitFor(() => expect(onCambio).toHaveBeenCalled());
  });

  it('tipo no válido: mensaje claro y no sube nada', async () => {
    vi.mocked(prepararLogo).mockRejectedValue(new LogoNoValidoError());
    montar();
    elegir(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
    expect(await screen.findByText(/debe ser una imagen PNG o JPG/)).toBeTruthy();
    expect(fetchApiForm).not.toHaveBeenCalled();
    expect(onCambio).not.toHaveBeenCalled();
  });

  it('demasiado pesado (413): mensaje en español', async () => {
    vi.mocked(prepararLogo).mockResolvedValue({ blob: new Blob(['p']), nombre: 'logo.png' });
    vi.mocked(fetchApiForm).mockRejectedValue(new ApiError('Payload Too Large', 413));
    montar();
    elegir(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText(/pesa más de 300 KB/)).toBeTruthy();
    expect(onCambio).not.toHaveBeenCalled();
  });

  it('muestra el error del servidor (p. ej. formato rechazado)', async () => {
    vi.mocked(prepararLogo).mockResolvedValue({ blob: new Blob(['p']), nombre: 'logo.png' });
    vi.mocked(fetchApiForm).mockRejectedValue(new ApiError('Formato de logo no válido. Usa una imagen PNG o JPG.', 400));
    montar();
    elegir(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText(/Formato de logo no válido/)).toBeTruthy();
  });

  it('con logo: vista previa con la URL de la API, «Cambiar logo» y Quitar con confirmación y DELETE', async () => {
    vi.mocked(fetchApi).mockResolvedValue({ logoArchivoUrl: null });
    montar({ logoArchivoUrl: '/tenants/publico/demo/logo?v=5' });
    const img = screen.getByTestId('logo-vista-previa') as HTMLImageElement;
    expect(img.src).toContain('/tenants/publico/demo/logo?v=5');
    expect(screen.getByRole('button', { name: /Cambiar logo/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Quitar logo/ }));
    expect(await screen.findByText(/¿Quitar el logo\?/)).toBeTruthy();
    expect(fetchApi).not.toHaveBeenCalled();
    const confirmar = screen.getAllByRole('button', { name: /Quitar logo/ }).at(-1)!;
    fireEvent.click(confirmar);
    await waitFor(() => expect(onCambio).toHaveBeenCalledWith(null));
    expect(fetchApi).toHaveBeenCalledWith('/usuarios/configuracion/logo', { method: 'DELETE' });
  });

  it('si falla el DELETE muestra el error y no notifica', async () => {
    vi.mocked(fetchApi).mockRejectedValue(new Error('Fallo de red'));
    montar({ logoArchivoUrl: '/tenants/publico/demo/logo?v=5' });
    fireEvent.click(screen.getByRole('button', { name: /Quitar logo/ }));
    fireEvent.click((await screen.findAllByRole('button', { name: /Quitar logo/ })).at(-1)!);
    expect(await screen.findByText(/Fallo de red/)).toBeTruthy();
    expect(onCambio).not.toHaveBeenCalled();
  });

  it('con archivo y enlace avisa que el archivo tiene prioridad; el enlace sigue editable', () => {
    montar({ logoArchivoUrl: '/tenants/publico/demo/logo?v=5', logoUrlExterno: 'https://cdn.example/l.png' });
    expect(screen.getByText(/Se usa el archivo subido/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Enlace del logo'), { target: { value: 'https://otro.example/l.png' } });
    expect(onExterno).toHaveBeenCalledWith('https://otro.example/l.png');
  });

  it('sin archivo, la vista previa usa el enlace externo', () => {
    montar({ logoUrlExterno: 'https://cdn.example/l.png' });
    expect((screen.getByTestId('logo-vista-previa') as HTMLImageElement).src).toBe('https://cdn.example/l.png');
  });
});
