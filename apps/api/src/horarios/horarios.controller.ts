import {
  Controller,
  Post,
  Get,
  Delete,
  Sse,
  Body,
  Param,
  Query,
  Req,
  Ip,
  Headers,
  ParseUUIDPipe,
  MessageEvent,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Public } from '../common/decorators/public.decorator';
import { HorariosService } from './horarios.service';
import { UpsertHorarioSemanalDto } from './dto/upsert-horario-semanal.dto';
import { CreateBloqueoDto } from './dto/create-bloqueo.dto';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';

@Controller('horarios')
export class HorariosController {
  constructor(private readonly horariosService: HorariosService) {}

  @Roles('admin')
  @Post('local')
  setHorarioLocal(@Body() dto: UpsertHorarioSemanalDto) {
    return this.horariosService.setHorarioLocal(dto);
  }

  @Roles('admin', 'empleado', 'recepcion')
  @Get('local')
  getHorarioLocal() {
    return this.horariosService.getHorarioLocal();
  }

  // En Hito 3, edición restringida exclusivamente a admin
  @Roles('admin')
  @Post('empleado/:empleadoId')
  setHorarioSemanal(
    @Param('empleadoId') empleadoId: string,
    @Body() dto: UpsertHorarioSemanalDto,
  ) {
    return this.horariosService.setHorarioSemanal(empleadoId, dto);
  }

  // Lectura abierta para todo el staff
  @Roles('admin', 'empleado', 'recepcion')
  @Get('empleado/:empleadoId')
  getHorarioSemanal(@Param('empleadoId') empleadoId: string) {
    return this.horariosService.getHorarioSemanal(empleadoId);
  }

  @Roles('admin')
  @Delete('empleado/:empleadoId')
  deleteHorarioSemanal(@Param('empleadoId') empleadoId: string) {
    return this.horariosService.deleteHorarioSemanal(empleadoId);
  }

  // En Hito 3, bloqueos administrativos solo por admin
  @Roles('admin')
  @Post('bloqueos')
  createBloqueo(@Body() dto: CreateBloqueoDto) {
    return this.horariosService.createBloqueo(dto);
  }

  @Roles('admin')
  @Delete('bloqueos/:id')
  deleteBloqueo(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.horariosService.deleteBloqueo(
      id,
      req.user.userId,
      ip,
      userAgent,
    );
  }

  // Lectura abierta
  @Roles('admin', 'empleado', 'recepcion')
  @Get('bloqueos/:empleadoId')
  getBloqueos(@Param('empleadoId') empleadoId: string) {
    return this.horariosService.getBloqueosVigentes(empleadoId);
  }

  @Roles('admin', 'recepcion')
  @Get('bloqueos-historial')
  getHistorialBloqueos() {
    return this.horariosService.getHistorialBloqueosStaff();
  }

  @Public() // Para que el widget del frontend o WhatsApp consulte libremente
  @Get('disponibilidad')
  getDisponibilidad(
    @Query('empleadoId') empleadoId: string,
    @Query('fecha') fecha: string,
  ) {
    return this.horariosService.getDisponibilidad(empleadoId, fecha);
  }

  // Calendario en tiempo real (ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §1) —
  // el cliente conecta esto ADEMÁS del fetch de /disponibilidad de arriba, no en su lugar.
  @Public()
  @Sse('disponibilidad/stream')
  disponibilidadStream(
    @Query('empleadoId') empleadoId: string,
    @Query('fecha') fecha: string,
  ): Observable<MessageEvent> {
    return this.horariosService.getDisponibilidadStream(empleadoId, fecha);
  }
}
