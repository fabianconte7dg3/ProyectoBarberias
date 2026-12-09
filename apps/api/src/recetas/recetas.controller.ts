import {
  Body,
  Controller,
  Get,
  Headers,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';
import { RecetasService } from './recetas.service';
import { CreateRecetaDto } from './dto/create-receta.dto';

@Controller('recetas')
@Roles('admin', 'empleado')
export class RecetasController {
  constructor(private readonly recetasService: RecetasService) {}

  @Post()
  create(@Body() dto: CreateRecetaDto, @Req() req: AuthenticatedRequest) {
    return this.recetasService.create(dto, req.user);
  }

  @Get('paciente/:pacienteId')
  findByPaciente(
    @Param('pacienteId', ParseUUIDPipe) pacienteId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.recetasService.findByPaciente(pacienteId, req.user);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.recetasService.findOne(id, req.user);
  }

  @Patch(':id/anular')
  anular(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.recetasService.anular(id, req.user, ip, userAgent);
  }
}
