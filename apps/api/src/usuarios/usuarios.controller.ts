import {
  Controller,
  Post,
  Put,
  Delete,
  Patch,
  Body,
  Req,
  Get,
  Param,
  Ip,
  Headers,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { UsuariosService } from './usuarios.service';
import { LOGO_MAX_BYTES } from './logo-imagen.util';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { ActivateStaffDto } from './dto/activate-staff.dto';
import { VerifyActivationTokenDto } from './dto/verify-activation-token.dto';
import { UpdateComisionDto } from './dto/update-comision.dto';
import { UpdateDisponibilidadDto } from './dto/update-disponibilidad.dto';
import { UpdateIdentidadDto } from './dto/update-identidad.dto';
import { ResetPinDto } from './dto/reset-pin.dto';
import { UpdateRegistroProfesionalDto } from './dto/update-registro-profesional.dto';
import { Roles, SinImpersonacion } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';

@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Roles('admin') // Solo administradores pueden invitar
  @SinImpersonacion()
  @Post('invite')
  inviteStaff(@Body() dto: InviteStaffDto, @Req() req: AuthenticatedRequest) {
    return this.usuariosService.inviteStaff(dto, req.user.tenantId);
  }

  @Roles('admin')
  @Post('configuracion/kill-switch')
  toggleKillSwitch(
    @Req() req: AuthenticatedRequest,
    @Body('activo') activo: boolean,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.toggleKillSwitch(
      req.user.tenantId,
      req.user.userId,
      activo,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Get('configuracion/identidad')
  obtenerIdentidad(@Req() req: AuthenticatedRequest) {
    return this.usuariosService.obtenerIdentidad(req.user.tenantId);
  }

  @Roles('admin')
  @Patch('configuracion/identidad')
  actualizarIdentidad(
    @Body() dto: UpdateIdentidadDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.actualizarIdentidad(
      req.user.tenantId,
      req.user.userId,
      dto,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Put('configuracion/logo')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: LOGO_MAX_BYTES, files: 1, fields: 0, parts: 2 },
    }),
  )
  subirLogo(
    @UploadedFile() file: { buffer?: Buffer } | undefined,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.guardarLogo(
      req.user.tenantId,
      req.user.userId,
      file?.buffer,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Delete('configuracion/logo')
  quitarLogo(
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.quitarLogo(
      req.user.tenantId,
      req.user.userId,
      ip,
      userAgent,
    );
  }

  @Public()
  @Post('activar')
  activateStaff(@Body() dto: ActivateStaffDto) {
    return this.usuariosService.activateStaff(dto);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('activacion/verificar')
  verificarTokenActivacion(@Body() dto: VerifyActivationTokenDto) {
    return this.usuariosService.verificarTokenActivacion(dto.token);
  }

  @Roles('admin')
  @SinImpersonacion()
  @Post(':id/reset-pin')
  resetPin(
    @Param('id') id: string,
    @Body() dto: ResetPinDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.resetPin(
      id,
      req.user.userId,
      dto.nuevoPin,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Patch(':id/comision')
  updateComision(
    @Param('id') id: string,
    @Body() dto: UpdateComisionDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.updateComision(
      id,
      dto.porcentajeComision,
      dto.porcentajeComisionProducto,
      req.user.userId,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Patch(':id/disponibilidad')
  updateDisponibilidad(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDisponibilidadDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.usuariosService.updateDisponibilidad(
      id,
      dto.recibeReservas,
      req.user.userId,
      ip,
      userAgent,
    );
  }

  @Roles('admin')
  @Patch(':id/registro-profesional')
  updateRegistroProfesional(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRegistroProfesionalDto,
  ) {
    return this.usuariosService.updateRegistroProfesional(
      id,
      dto.registroProfesional,
    );
  }

  @Roles('admin', 'empleado', 'recepcion')
  @Get()
  findAll() {
    return this.usuariosService.findAll();
  }

  @Roles('admin', 'empleado', 'recepcion')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usuariosService.findOne(id);
  }
}
