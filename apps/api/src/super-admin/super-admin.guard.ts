import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type {
  SuperAdminAuthenticatedRequest,
  SuperAdminJwtPayload,
} from '../common/types/authenticated-request.type';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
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
        return true;
      } catch {
        throw new UnauthorizedException(
          'Token de SuperAdmin inválido o expirado.',
        );
      }
    });
  }
}
