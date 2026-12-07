import { Controller, Get, Param, Res, StreamableFile } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { RegistrosSaludService } from './registros-salud.service';

@Controller('carnet')
export class CarnetPublicoController {
  constructor(private readonly registrosSaludService: RegistrosSaludService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('publico/:slug/:token')
  obtenerCarnetPublico(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.registrosSaludService.obtenerCarnetPublico(slug, token);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('publico/:slug/:token/foto')
  async obtenerFotoCarnetPublico(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const imagen = await this.registrosSaludService.obtenerFotoCarnetPublico(
      slug,
      token,
    );
    res.setHeader('Content-Type', 'image/jpeg');
    return new StreamableFile(imagen);
  }
}
