import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  Res,
  Req,
  HttpCode,
  HttpStatus,
  UseGuards,
  Ip,
  Headers,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  SuperAdminService,
  CreateTenantDto,
  ActivateAdminDto,
} from './super-admin.service';
import { SuperAdminGuard } from './super-admin.guard';
import { Public } from '../common/decorators/public.decorator';
import type { Response, Request } from 'express';
import type { SuperAdminAuthenticatedRequest } from '../common/types/authenticated-request.type';

function extractRequestMeta(req: Request): { ip: string; userAgent: string } {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const rawUa = req.headers['user-agent'];
  const userAgent = typeof rawUa === 'string' ? rawUa : 'unknown';
  return {
    ip: forwardedIp || req.ip || '127.0.0.1',
    userAgent: userAgent || 'unknown',
  };
}

@Controller('super-admin')
export class SuperAdminController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Public()
  @Get('setup/status')
  async checkSetupStatus() {
    return this.superAdminService.checkSetupStatus();
  }

  @Public()
  @Get('setup/iniciar')
  async iniciarSetup() {
    return this.superAdminService.iniciarSetup();
  }

  @Public()
  @Post('setup/completar')
  async completarSetup(
    @Body()
    body: {
      email: string;
      password: string;
      totpSecret: string;
      codigoTotp: string;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.superAdminService.completarSetup(body);
    res.cookie('jwt', result.accessToken, {
      httpOnly: true,
      secure: process.env?.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });
    return result;
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async loginPaso1(
    @Body() body: { email: string; password: string },
    @Req() req: Request,
  ) {
    return this.superAdminService.iniciarLogin(
      body.email,
      body.password,
      extractRequestMeta(req),
    );
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login/verificar-totp')
  async loginPaso2(
    @Body() body: { tempToken: string; codigoTotp: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.superAdminService.verificarTotp(
      body.tempToken,
      body.codigoTotp,
      extractRequestMeta(req),
    );

    res.cookie('jwt', result.accessToken, {
      httpOnly: true,
      secure: process.env?.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });

    return {
      message: result.message,
      usuario: result.usuario,
      accessToken: result.accessToken,
    };
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('stats')
  async getStats() {
    return this.superAdminService.obtenerEstadisticas();
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('tenants')
  async getTenants() {
    return this.superAdminService.listarTenants();
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Post('tenants')
  async crearTenant(@Body() body: CreateTenantDto) {
    return this.superAdminService.crearTenantManual(body);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('tenants/:id')
  async getTenantDetalle(@Param('id') id: string) {
    return this.superAdminService.obtenerDetalleTenant(id);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @HttpCode(HttpStatus.OK)
  @Post('tenants/:id/impersonar')
  async impersonarTenant(
    @Param('id') id: string,
    @Req() req: SuperAdminAuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const superAdmin = {
      sub: req.user.sub,
      email: req.user.email ?? '',
    };
    const { accessToken, ...body } =
      await this.superAdminService.impersonarTenant(
        id,
        superAdmin,
        extractRequestMeta(req),
      );

    // Cookie httpOnly `jwt`, igual que un login admin real — nunca se devuelve
    // el token en el body de la respuesta (endpoint sensible, sin necesidad de
    // que el JS del cliente lo lea).
    res.cookie('jwt', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 60 * 1000,
    });

    return body;
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @HttpCode(HttpStatus.OK)
  @Post('tenants/:id/recuperar-admin')
  async recuperarAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: SuperAdminAuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.superAdminService.generarRecuperacionAdmin(
      id,
      { sub: req.user.sub, email: req.user.email ?? '' },
      { ip, userAgent },
    );
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('activar-admin')
  async activarAdmin(
    @Body() body: ActivateAdminDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.superAdminService.activarAdminManual(body, { ip, userAgent });
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Patch('tenants/:id/estado')
  async cambiarEstado(
    @Param('id') id: string,
    @Body('estado') estado: 'activo' | 'suspendido_pago' | 'cancelado',
  ) {
    return this.superAdminService.cambiarEstadoTenant(id, estado);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Patch('tenants/:id/plan')
  async cambiarPlan(
    @Param('id') id: string,
    @Body('plan') plan: 'independiente' | 'basico' | 'pro' | 'premium',
  ) {
    return this.superAdminService.cambiarPlanTenant(id, plan);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('planes')
  async listarPlanes() {
    return this.superAdminService.listarPlanes();
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Patch('tenants/:id/pagante')
  async marcarPagante(
    @Param('id') id: string,
    @Body('pagante') pagante: boolean,
  ) {
    return this.superAdminService.marcarComoPagante(id, pagante);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Post('tenants/:id/kill-switch')
  async toggleKillSwitch(
    @Param('id') id: string,
    @Body('bloqueado') bloqueado: boolean,
  ) {
    return this.superAdminService.toggleKillSwitchPlatform(id, bloqueado);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('business-metrics')
  async getBusinessMetrics() {
    return this.superAdminService.obtenerMetricasNegocio();
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Get('security-alerts')
  async getSecurityAlerts(@Query('atendida') atendidaStr?: string) {
    const atendida =
      atendidaStr === 'true'
        ? true
        : atendidaStr === 'false'
          ? false
          : undefined;
    return this.superAdminService.obtenerAlertasSeguridad(atendida);
  }

  @Public()
  @UseGuards(SuperAdminGuard)
  @Patch('security-alerts/:id/atendida')
  async marcarAlertaAtendida(@Param('id') id: string) {
    return this.superAdminService.marcarAlertaAtendida(id);
  }
}
