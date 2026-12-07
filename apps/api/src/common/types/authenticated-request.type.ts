import type { Request } from 'express';
import type { Rol } from '../decorators/roles.decorator';

export interface AuthUser {
  userId: string;
  tenantId: string;
  tenantSlug?: string;
  rol: Rol;
  nombreCompleto?: string;
  imp?: boolean;
  impBy?: string;
  impByEmail?: string;
}

export interface SuperAdminJwtPayload {
  sub: string;
  email?: string;
  rol: 'superadmin';
  type?: string;
}

export interface RequestUser {
  userId?: string;
  sub?: string;
  id?: string;
  tenantId?: string;
  rol?: Rol | 'superadmin';
  email?: string;
  type?: string;
  imp?: boolean;
  impBy?: string;
  impByEmail?: string;
}

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
}

export interface SuperAdminAuthenticatedRequest extends Request {
  user: SuperAdminJwtPayload;
}

export interface OptionalAuthRequest extends Request {
  user?: RequestUser;
}
