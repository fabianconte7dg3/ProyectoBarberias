import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, cleanup, fireEvent } from '@testing-library/react';
import { RENOVAR_SESION_INTERVALO_MS, useRenovarSesion } from './useRenovarSesion';
import { API_URL, configurarNavegacion401ParaPruebas } from '@/lib/api';

describe('useRenovarSesion', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    configurarNavegacion401ParaPruebas();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('no renueva por temporizadores ni sin interacción', () => {
    renderHook(() => useRenovarSesion(true));
    vi.advanceTimersByTime(60 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renueva al tocar o teclear, como mucho una vez cada 5 minutos', () => {
    renderHook(() => useRenovarSesion(true));

    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document.body, { key: 'a' });
    vi.advanceTimersByTime(RENOVAR_SESION_INTERVALO_MS - 1);
    fireEvent.pointerDown(document.body);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/auth/renovar`, {
      method: 'POST',
      credentials: 'include',
    });

    vi.advanceTimersByTime(1);
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('no escucha mientras la sesión no está verificada ni tras desmontar', () => {
    const { rerender, unmount } = renderHook(({ activo }) => useRenovarSesion(activo), {
      initialProps: { activo: false },
    });
    fireEvent.pointerDown(document.body);
    rerender({ activo: true });
    unmount();
    fireEvent.pointerDown(document.body);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignora un 401 o un fallo de red sin redirigir ni limpiar la sesión', async () => {
    const navegar = vi.fn();
    configurarNavegacion401ParaPruebas(navegar);
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem });
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockRejectedValueOnce(new TypeError('sin red'));

    renderHook(() => useRenovarSesion(true));
    fireEvent.pointerDown(document.body);
    await vi.advanceTimersByTimeAsync(RENOVAR_SESION_INTERVALO_MS);
    fireEvent.pointerDown(document.body);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(navegar).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });
});
