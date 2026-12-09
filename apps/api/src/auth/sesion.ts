import { createHmac } from 'crypto';
import type { ConfigService } from '@nestjs/config';

/** La sesión del negocio se cierra tras este tiempo sin renovarse. */
export const SESION_INACTIVIDAD_SEG = 2 * 60 * 60;
/** Tope absoluto desde el login, por mucho que se renueve. */
export const SESION_MAXIMA_SEG = 12 * 60 * 60;

/**
 * Huella de la credencial vigente (hash de contraseña o de PIN): si la credencial
 * cambia, los tokens emitidos con la anterior dejan de valer.
 */
export function huellaCredencial(
  config: ConfigService,
  hashCredencial: string,
): string {
  const secreto = config.get<string>(
    'JWT_SECRET',
    'super_secret_dev_key_change_in_prod',
  );
  return createHmac('sha256', secreto)
    .update(hashCredencial)
    .digest('base64url')
    .slice(0, 22);
}

// Sesiones cerradas (sid -> caducidad en ms). En memoria, como los intentos
// fallidos de login: sirve para una sola instancia de la API.
const revocadas = new Map<string, number>();

export function revocarSesion(sid: string): void {
  const ahora = Date.now();
  for (const [id, caduca] of revocadas) {
    if (caduca <= ahora) revocadas.delete(id);
  }
  revocadas.set(sid, ahora + SESION_MAXIMA_SEG * 1000);
}

export function sesionRevocada(sid: string): boolean {
  return (revocadas.get(sid) ?? 0) > Date.now();
}
