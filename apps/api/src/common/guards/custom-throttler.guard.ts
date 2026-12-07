import { Injectable, ExecutionContext, Inject } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerException } from '@nestjs/throttler';
import type { Request } from 'express';
import { DRIZZLE_POOL_DB } from '../../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  @Inject(DRIZZLE_POOL_DB) private readonly db!: NodePgDatabase<typeof schema>;

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    // Usar exclusivamente req.ip (resuelto por Express según 'trust proxy'),
    // nunca el header crudo X-Forwarded-For para evitar falsificaciones.
    return super.getTracker(req);
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
  ): Promise<void> {
    const req = context.switchToHttp().getRequest<Request>();
    const url = req.url || '';
    const ip = req.ip || 'unknown';

    // Dos superficies valen una alerta persistida: la consola SuperAdmin y los
    // logins. El resto (429 de navegacion normal) solo devuelve el error, para no
    // llenar alertas_seguridad de ruido.
    const esLogin = url.includes('/auth/login/');
    const esSuperAdmin = url.includes('/super-admin');

    if (esSuperAdmin || esLogin) {
      try {
        await this.db.insert(schema.alertasSeguridad).values({
          tipo: esSuperAdmin ? 'rate_limit_superadmin' : 'rate_limit_login',
          nivel: 'warning',
          mensaje: esSuperAdmin
            ? `Límite de tasa excedido en Consola SuperAdmin (${url}) desde IP: ${ip}`
            : `Posible fuerza bruta: límite de intentos de login excedido en ${url} desde IP: ${ip}`,
          metadatos: { url, ip, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Error guardando alerta de rate limit:', err);
      }
    }

    throw new ThrottlerException(
      'Demasiadas peticiones. Por favor, intenta más tarde.',
    );
  }
}
