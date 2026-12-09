import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ROLES_KEY,
  SIN_IMPERSONACION_KEY,
  Rol,
} from '../decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { OptionalAuthRequest } from '../types/authenticated-request.type';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<Rol[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      throw new ForbiddenException(
        'Acceso denegado: este endpoint no especifica roles (deny-by-default).',
      );
    }

    const { user } = context.switchToHttp().getRequest<OptionalAuthRequest>();

    if (!user || !user.rol || user.rol === 'superadmin') {
      throw new ForbiddenException('No tienes permisos suficientes.');
    }

    const hasRole = requiredRoles.includes(user.rol);
    if (!hasRole) {
      throw new ForbiddenException(
        'No tienes permisos suficientes para esta acción.',
      );
    }

    if (
      user.imp &&
      this.reflector.getAllAndOverride<boolean>(SIN_IMPERSONACION_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      throw new ForbiddenException(
        'En modo soporte no se pueden crear ni cambiar accesos del negocio.',
      );
    }

    return true;
  }
}
