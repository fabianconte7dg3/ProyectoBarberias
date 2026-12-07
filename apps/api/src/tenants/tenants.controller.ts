import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { TenantsService } from './tenants.service';
import { Public } from '../common/decorators/public.decorator';

@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  // El SSR de apps/web consulta este endpoint desde una sola IP para todos los
  // negocios; requiere un límite propio holgado para evitar 429 en carga normal.
  @Public()
  @Throttle({ default: { limit: 1200, ttl: 60000 } })
  @Get('publico/:slug')
  findPublicBySlug(@Param('slug') slug: string) {
    return this.tenantsService.findPublicBySlug(slug);
  }

  /**
   * Endpoint `ask` de Caddy on-demand TLS (infrastructure/production/Caddyfile).
   * Caddy espera 200 para autorizar la emisión del certificado, cualquier otro
   * código para denegarla — sin este chequeo, on-demand TLS emitiría un
   * certificado para cualquier hostname apuntado a la IP del servidor.
   */
  @Public()
  @Get('validar-dominio')
  async validarDominio(@Query('domain') domain: string) {
    const permitido = domain
      ? await this.tenantsService.validarDominioParaTls(domain)
      : false;
    if (!permitido) throw new ForbiddenException();
    return { ok: true };
  }
}
