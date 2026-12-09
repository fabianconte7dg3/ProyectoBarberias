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
import { huellaCredencial, sesionRevocada } from './sesion';

interface RawJwtPayload {
  sub?: unknown;
  tenantId?: unknown;
  rol?: unknown;
  type?: unknown;
  imp?: unknown;
  impBy?: unknown;
  impByEmail?: unknown;
  ini?: unknown;
  sid?: unknown;
  cv?: unknown;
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
    const { user, negocio } = await runInTenantScope(
      this.db,
      tenantId,
      async (tx) => {
        const [u] = await tx
          .select({
            activo: schema.usuarios.activo,
            rol: schema.usuarios.rol,
            password: schema.usuarios.password,
            pinAcceso: schema.usuarios.pinAcceso,
          })
          .from(schema.usuarios)
          .where(eq(schema.usuarios.id, sub))
          .limit(1);
        // Solo las sesiones de login normal (con `cv`); la impersonación debe
        // poder entrar a un negocio bloqueado o suspendido.
        if (payload.cv === undefined) return { user: u, negocio: undefined };
        const [n] = await tx
          .select({
            estado: schema.barberias.estado,
            bloqueadoPorPlataforma: schema.barberias.bloqueadoPorPlataforma,
          })
          .from(schema.barberias)
          .where(eq(schema.barberias.id, tenantId))
          .limit(1);
        return { user: u, negocio: n };
      },
    );

    if (!user || !user.activo) {
      throw new UnauthorizedException('Usuario inactivo o no encontrado.');
    }

    if (!isRol(payload.rol)) {
      throw new UnauthorizedException('Rol inválido en token.');
    }

    if (user.rol !== payload.rol) {
      throw new UnauthorizedException('El rol de la sesión cambió.');
    }

    const { ini, sid, cv } = payload;
    if (cv !== undefined) {
      if (
        !negocio ||
        negocio.bloqueadoPorPlataforma ||
        negocio.estado !== 'activo'
      ) {
        throw new UnauthorizedException('El negocio no está disponible.');
      }
      const credencial = user.rol === 'admin' ? user.password : user.pinAcceso;
      if (
        !credencial ||
        cv !== huellaCredencial(this.configService, credencial)
      ) {
        throw new UnauthorizedException('La credencial de la sesión cambió.');
      }
    }
    if (typeof sid === 'string' && sesionRevocada(sid)) {
      throw new UnauthorizedException('La sesión fue cerrada.');
    }

    return {
      userId: sub,
      tenantId,
      rol: payload.rol,
      ...(typeof ini === 'number' &&
      typeof sid === 'string' &&
      typeof cv === 'string'
        ? { sesion: { ini, sid, cv } }
        : {}),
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
