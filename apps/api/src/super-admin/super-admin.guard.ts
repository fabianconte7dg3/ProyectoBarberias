import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Inject,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import * as schema from '../database/schema';
import type {
  SuperAdminAuthenticatedRequest,
  SuperAdminJwtPayload,
} from '../common/types/authenticated-request.type';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  canActivate(context: ExecutionContext): Promise<boolean> {
    return Promise.resolve().then(() => {
      const request = context
        .switchToHttp()
        .getRequest<SuperAdminAuthenticatedRequest>();
      const authHeader = request.headers.authorization;

      let token: string | undefined;

      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      } else {
        const cookies = request.cookies as Record<string, unknown> | undefined;
        const superJwt = cookies?.super_jwt;
        const jwt = cookies?.jwt;
        if (typeof superJwt === 'string' && superJwt) {
          token = superJwt;
        } else if (typeof jwt === 'string' && jwt) {
          token = jwt;
        }
      }

      if (!token) {
        throw new UnauthorizedException('Token de SuperAdmin requerido.');
      }

      try {
        const secret = this.configService.get<string>(
          'JWT_SECRET',
          'super_secret_dev_key_change_in_prod',
        );
        const payload = this.jwtService.verify<SuperAdminJwtPayload>(token, {
          secret,
        });

        if (payload.type === 'mfa_pending' || payload.rol !== 'superadmin') {
          throw new UnauthorizedException(
            'Token de autenticación incompleto (2FA pendiente) o sin privilegios de SuperAdmin.',
          );
        }

        request.user = payload;
      } catch {
        throw new UnauthorizedException(
          'Token de SuperAdmin inválido o expirado.',
        );
      }

      return this.verificarCuentaActiva(request.user.sub);
    });
  }

  private async verificarCuentaActiva(id: string): Promise<boolean> {
    const [cuenta] = await this.db
      .select({ id: schema.plataformaAdmins.id })
      .from(schema.plataformaAdmins)
      .where(
        and(
          eq(schema.plataformaAdmins.id, id),
          eq(schema.plataformaAdmins.activo, true),
        ),
      )
      .limit(1);

    if (!cuenta) {
      throw new UnauthorizedException('SuperAdmin inactivo o no encontrado.');
    }
    return true;
  }
}
