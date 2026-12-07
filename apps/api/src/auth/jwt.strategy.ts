import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { eq } from 'drizzle-orm';
import { ConfigService } from '@nestjs/config';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import type { Request } from 'express';
import { isRol } from '../common/decorators/roles.decorator';

interface RawJwtPayload {
  sub?: unknown;
  tenantId?: unknown;
  rol?: unknown;
  type?: unknown;
  imp?: unknown;
  impBy?: unknown;
  impByEmail?: unknown;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly configService: ConfigService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request) => {
          const cookies = req?.cookies as Record<string, unknown> | undefined;
          const jwt = cookies?.jwt;
          return typeof jwt === 'string' ? jwt : null;
        },
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>(
        'JWT_SECRET',
        'super_secret_dev_key_change_in_prod',
      ),
    });
  }

  async validate(rawPayload: unknown) {
    if (!rawPayload || typeof rawPayload !== 'object') {
      throw new UnauthorizedException('Token inválido.');
    }

    const payload = rawPayload as RawJwtPayload;
    if (typeof payload.sub !== 'string' || !payload.sub) {
      throw new UnauthorizedException('Token inválido.');
    }
    const sub = payload.sub;

    if (payload.rol === 'superadmin') {
      const [superAdmin] = await this.db
        .select({
          id: schema.plataformaAdmins.id,
          activo: schema.plataformaAdmins.activo,
        })
        .from(schema.plataformaAdmins)
        .where(eq(schema.plataformaAdmins.id, sub))
        .limit(1);

      if (!superAdmin || !superAdmin.activo) {
        throw new UnauthorizedException('SuperAdmin inactivo o no encontrado.');
      }

      return {
        userId: sub,
        rol: 'superadmin' as const,
      };
    }

    if (typeof payload.tenantId !== 'string' || !payload.tenantId) {
      return {
        userId: sub,
        type: typeof payload.type === 'string' ? payload.type : undefined,
      };
    }
    const tenantId = payload.tenantId;

    // Validar en BD que el usuario siga activo (Kill Switch y revocaciones)
    const user = await runInTenantScope(this.db, tenantId, async (tx) => {
      const [u] = await tx
        .select({ id: schema.usuarios.id, activo: schema.usuarios.activo })
        .from(schema.usuarios)
        .where(eq(schema.usuarios.id, sub))
        .limit(1);
      return u;
    });

    if (!user || !user.activo) {
      throw new UnauthorizedException('Usuario inactivo o no encontrado.');
    }

    if (!isRol(payload.rol)) {
      throw new UnauthorizedException('Rol inválido en token.');
    }

    return {
      userId: sub,
      tenantId,
      rol: payload.rol,
      // Impersonation (Fase 6.3): se propagan estos claims solo si el JWT los
      // trae (tokens de login normal no los tienen) para que GET /auth/me
      // exponga el aviso al frontend sin tocar el resto del contrato.
      ...(payload.imp
        ? {
            imp: true,
            impBy:
              typeof payload.impBy === 'string' ? payload.impBy : undefined,
            impByEmail:
              typeof payload.impByEmail === 'string'
                ? payload.impByEmail
                : undefined,
          }
        : {}),
    };
  }
}
