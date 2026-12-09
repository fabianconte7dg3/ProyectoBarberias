import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ESPERA_RENOVACION_MS, fetchApi, renovarSesion } from './api';

describe('cerrar sesión con una renovación en curso', () => {
  const fetchMock = vi.fn();
  const rutas = () => fetchMock.mock.calls.map(([url]) => new URL(url as string).pathname);
  const ok = () => new Response('{}', { status: 200 });

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('espera a que la renovación termine antes de llamar a /auth/logout', async () => {
    let terminar: (r: Response) => void = () => {};
    fetchMock
      .mockReturnValueOnce(new Promise<Response>((resolve) => (terminar = resolve)))
      .mockResolvedValueOnce(ok());

    renovarSesion();
    const cierre = fetchApi('/auth/logout', { method: 'POST' });
    await vi.advanceTimersByTimeAsync(ESPERA_RENOVACION_MS - 1);
    expect(rutas()).toEqual(['/auth/renovar']);

    terminar(ok());
    await cierre;
    expect(rutas()).toEqual(['/auth/renovar', '/auth/logout']);
  });

  it('no se queda colgado si la renovación no responde', async () => {
    fetchMock.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(ok());

    renovarSesion();
    const cierre = fetchApi('/auth/logout', { method: 'POST' });
    await vi.advanceTimersByTimeAsync(ESPERA_RENOVACION_MS);
    await cierre;

    expect(rutas()).toEqual(['/auth/renovar', '/auth/logout']);
  });
});
