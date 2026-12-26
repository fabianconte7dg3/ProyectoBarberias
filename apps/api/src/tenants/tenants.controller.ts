import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Headers,
  NotFoundException,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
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
   * Logo subido por el negocio. Público (lo cargan las páginas de reserva, el
   * carnet y el login). La URL lleva `?v=<fecha>` para romper la caché al
   * cambiarlo; además se valida con ETag.
   */
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  @Get('publico/:slug/logo')
  async obtenerLogo(
    @Param('slug') slug: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // La web y la API pueden estar en orígenes distintos: debe poder usarse en <img>.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const logo = await this.tenantsService.obtenerLogoPublico(slug);
    if (!logo) {
      res.setHeader('Cache-Control', 'no-store');
      throw new NotFoundException('Logo no encontrado');
    }
    const etag = `"${logo.actualizadoAt.getTime()}-${logo.imagen.length}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    if (ifNoneMatch === etag) {
      res.status(304);
      return;
    }
    res.setHeader('Content-Type', logo.tipo);
    return new StreamableFile(logo.imagen);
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
