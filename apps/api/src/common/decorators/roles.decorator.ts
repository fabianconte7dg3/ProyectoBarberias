import { SetMetadata } from '@nestjs/common';
import { rolUsuarioEnum } from '../../database/schema';

// Convertimos el tuple a un tipo para TypeScript
export type Rol = (typeof rolUsuarioEnum.enumValues)[number];

export function isRol(value: unknown): value is Rol {
  return (
    typeof value === 'string' &&
    (rolUsuarioEnum.enumValues as readonly string[]).includes(value)
  );
}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES_KEY, roles);

/** El endpoint no admite sesiones de soporte (claim `imp`). */
export const SIN_IMPERSONACION_KEY = 'sinImpersonacion';
export const SinImpersonacion = () => SetMetadata(SIN_IMPERSONACION_KEY, true);
