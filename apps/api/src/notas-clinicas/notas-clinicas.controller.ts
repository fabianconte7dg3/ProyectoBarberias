import { Controller, Post, Get, Body, Param, Req } from '@nestjs/common';
import { NotasClinicasService } from './notas-clinicas.service';
import { CreateNotaClinicaDto } from './dto/create-nota-clinica.dto';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';

@Controller('notas-clinicas')
export class NotasClinicasController {
  constructor(private readonly notasClinicasService: NotasClinicasService) {}

  @Roles('admin', 'recepcion', 'empleado')
  @Post()
  create(@Body() dto: CreateNotaClinicaDto, @Req() req: AuthenticatedRequest) {
    return this.notasClinicasService.create(dto, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get('cita/:citaId')
  findFullByCita(
    @Param('citaId') citaId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.notasClinicasService.findFullByCita(citaId, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get('mias')
  findMisNotas(@Req() req: AuthenticatedRequest) {
    return this.notasClinicasService.findMisNotas(req.user.userId);
  }

  @Roles('admin')
  @Get('metadata/paciente/:pacienteId')
  findMetadataByPaciente(@Param('pacienteId') pacienteId: string) {
    return this.notasClinicasService.findMetadataByPaciente(pacienteId);
  }
}
