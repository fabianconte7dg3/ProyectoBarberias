import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { PacientesService } from './pacientes.service';
import { CreatePacienteDto } from './dto/create-paciente.dto';
import { UpdatePacienteDto } from './dto/update-paciente.dto';
import { BuscarPacientesDto } from './dto/buscar-pacientes.dto';
import { UpdateFichaPacienteDto } from './dto/update-ficha-paciente.dto';
import { CarnetEnlaceDto } from './dto/carnet-enlace.dto';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';
import { RegistrosSaludService } from '../registros-salud/registros-salud.service';
import { CreateRegistroSaludDto } from '../registros-salud/dto/create-registro-salud.dto';

@Controller('pacientes')
export class PacientesController {
  constructor(
    private readonly pacientesService: PacientesService,
    private readonly registrosSaludService: RegistrosSaludService,
  ) {}

  @Roles('admin', 'recepcion', 'empleado')
  @Post()
  create(@Body() dto: CreatePacienteDto) {
    return this.pacientesService.create(dto);
  }

  // Declarado ANTES de GET :id para que Nest/Express no capture "buscar" como :id
  @Roles('admin', 'recepcion', 'empleado')
  @Get('buscar')
  buscar(@Query() query: BuscarPacientesDto) {
    return this.pacientesService.buscarVeterinaria(query);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get()
  findAllByCliente(@Query('clienteId') clienteId?: string) {
    if (!clienteId) {
      throw new BadRequestException('El query param clienteId es requerido.');
    }
    return this.pacientesService.findAllByCliente(clienteId);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get(':id/ficha')
  obtenerFicha(@Param('id', ParseUUIDPipe) id: string) {
    return this.pacientesService.obtenerFicha(id);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.pacientesService.findOne(id);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Patch(':id/ficha')
  actualizarFicha(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFichaPacienteDto,
  ) {
    return this.pacientesService.actualizarFicha(id, dto);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdatePacienteDto) {
    return this.pacientesService.update(id, dto);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post(':id/registros')
  crearRegistro(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRegistroSaludDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.registrosSaludService.crearRegistro(id, dto, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post(':id/carnet-enlace')
  generarCarnetEnlace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CarnetEnlaceDto,
  ) {
    return this.pacientesService.generarCarnetEnlace(id, dto?.regenerar);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Delete(':id/carnet-enlace')
  revocarCarnetEnlace(@Param('id', ParseUUIDPipe) id: string) {
    return this.pacientesService.revocarCarnetEnlace(id);
  }
}
