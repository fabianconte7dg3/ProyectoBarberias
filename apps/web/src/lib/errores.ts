/**
 * Extrae un mensaje legible de lo que sea que haya caído en un `catch`.
 *
 * Existe para no tipar los catch como `any` (que era la forma en que 65 bloques del
 * frontend accedían a `err.message`): en TypeScript el valor capturado es `unknown`
 * porque un `throw` puede lanzar cualquier cosa, no solo un `Error`.
 */
export function mensajeDeError(err: unknown, fallback = 'Ocurrió un error inesperado'): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const { message } = err as { message: unknown };
    if (typeof message === 'string') return message;
  }
  return fallback;
}
