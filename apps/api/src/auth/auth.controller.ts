import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Res,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterBarberiaDto } from './dto/register-barberia.dto';
import { LoginAdminDto } from './dto/login-admin.dto';
import { LoginStaffDto } from './dto/login-staff.dto';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('barberias')
  registerBarberia(@Body() dto: RegisterBarberiaDto) {
    return this.authService.registerBarberia(dto);
  }

  // Umbral estricto contra fuerza bruta: 5 intentos por minuto por IP, frente a
  // los 120/min globales de app.module.ts.
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login/admin')
  async loginAdmin(
    @Body() dto: LoginAdminDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginAdmin(dto);

    res.cookie('jwt', result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000, // 12 horas
    });

    return {
      message: 'Login exitoso',
      accessToken: result.accessToken,
      ...(result.tenantSlug ? { tenantSlug: result.tenantSlug } : {}),
      usuario: result.usuario,
    };
  }

  @Public()
  @Get('staff/:slug')
  getStaffForLogin(@Param('slug') slug: string) {
    return this.authService.getStaffForLogin(slug);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('jwt', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return { message: 'Logout exitoso' };
  }

  // Igual que login/admin, y aqui importa mas todavia: el PIN es de 4 digitos
  // (10.000 combinaciones), asi que sin rate limiting es fuerza bruta trivial.
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login/staff')
  async loginStaff(
    @Body() dto: LoginStaffDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginStaff(dto);

    res.cookie('jwt', result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000, // 12 horas
    });

    return {
      message: 'Login exitoso',
      usuario: result.usuario,
    };
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get('me')
  getMe(@Req() req: AuthenticatedRequest) {
    return this.authService.getMe(req.user);
  }
}
