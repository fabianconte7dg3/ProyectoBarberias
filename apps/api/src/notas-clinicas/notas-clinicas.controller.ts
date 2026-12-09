import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  ParseUUIDPipe,
  Req,
} from '@nestjs/common';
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
    @Param('citaId', ParseUUIDPipe) citaId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.notasClinicasService.findFullByCita(citaId, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get('mias')
  findMisNotas(@Req() req: AuthenticatedRequest) {
    return this.notasClinicasService.findMisNotas(req.user);
  }

  @Roles('admin', 'empleado')
  @Get('paciente/:pacienteId')
  findByPaciente(
    @Param('pacienteId', ParseUUIDPipe) pacienteId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.notasClinicasService.findByPaciente(pacienteId, req.user);
  }

  @Roles('admin')
  @Get('metadata/paciente/:pacienteId')
  findMetadataByPaciente(
    @Param('pacienteId', ParseUUIDPipe) pacienteId: string,
  ) {
    return this.notasClinicasService.findMetadataByPaciente(pacienteId);
  }
}
