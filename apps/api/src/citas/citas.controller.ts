import {
  Controller,
  Post,
  Body,
  Headers,
  Patch,
  Param,
  Get,
  Query,
  Req,
  Inject,
  Res,
  HttpStatus,
  NotFoundException,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';
import { CitasService } from './citas.service';
import { CreateCitaDto } from './dto/create-cita.dto';
import { CreateCitasGrupalesDto } from './dto/create-citas-grupales.dto';
import { BloquearTurnoDto } from './dto/bloquear-turno.dto';
import { UpdateEstadoCitaDto } from './dto/update-estado.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Throttle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { runInTenantScope } from '../database/tenant/tenant.utils';

@Controller('citas')
export class CitasController {
  constructor(
    private readonly citasService: CitasService,
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Public()
  @Post('publica')
  async crearCitaPublica(
    @Body() data: CreateCitaDto,
    @Headers('idempotency-key') idempotencyKey: string,
    @Headers('x-tenant-slug') tenantSlug: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey) {
      idempotencyKey = `pub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    }

    // Resolver Tenant por Slug para peticiones públicas
    const tenantResult = await this.db.execute<{ id: string }>(
      sql`SELECT id FROM auth_get_tenant_by_slug(${tenantSlug || 'barberia-carlos'})`,
    );
    const tenantId = tenantResult.rows[0]?.id;
    if (!tenantId) throw new NotFoundException('Negocio no encontrado');

    return runInTenantScope(this.db, tenantId, async () => {
      const result = await this.citasService.crearCita(
        data,
        idempotencyKey,
        true,
      );
      if (result.isExisting) {
        res.status(HttpStatus.OK);
      }
      return result.cita;
    });
  }

  @Public()
  @Post('publica/:id/confirmar')
  async confirmarCitaPublica(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token: string,
  ) {
    return this.citasService.confirmarCita(id, token);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post()
  async crearCita(
    @Body() data: CreateCitaDto,
    @Headers('idempotency-key') idempotencyKey: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
    }
    const result = await this.citasService.crearCita(data, idempotencyKey);

    if (result.isExisting) {
      res.status(HttpStatus.OK);
    }

    return result.cita;
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Public()
  @Post('grupo/publica')
  async crearCitasGrupalesPublica(
    @Body() data: CreateCitasGrupalesDto,
    @Headers('idempotency-key') idempotencyKey: string,
    @Headers('x-tenant-slug') tenantSlug: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey) {
      idempotencyKey = `pub_grupo_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    }

    const tenantResult = await this.db.execute<{ id: string }>(
      sql`SELECT id FROM auth_get_tenant_by_slug(${tenantSlug || 'barberia-carlos'})`,
    );
    const tenantId = tenantResult.rows[0]?.id;
    if (!tenantId) throw new NotFoundException('Negocio no encontrado');

    return runInTenantScope(this.db, tenantId, async () => {
      const result = await this.citasService.crearCitasGrupales(
        data,
        idempotencyKey,
        true,
      );
      if (result.isExisting) {
        res.status(HttpStatus.OK);
      }
      return result;
    });
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post('grupo')
  async crearCitasGrupales(
    @Body() data: CreateCitasGrupalesDto,
    @Headers('idempotency-key') idempotencyKey: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
    }
    const result = await this.citasService.crearCitasGrupales(
      data,
      idempotencyKey,
    );

    if (result.isExisting) {
      res.status(HttpStatus.OK);
    }

    return result;
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get()
  async getCitas(
    @Req() req: AuthenticatedRequest,
    @Query('fecha') fechaStr?: string,
    @Query('empleadoId') empleadoId?: string,
    @Query('pacienteId', new ParseUUIDPipe({ optional: true }))
    pacienteId?: string,
  ) {
    return this.citasService.obtenerCitasAgenda({
      user: req.user,
      fechaStr,
      empleadoId,
      pacienteId,
    });
  }

  @Public() // Los clientes bloquean temporalmente desde la web sin auth
  @Post('bloquear')
  async bloquearTurno(
    @Body() data: BloquearTurnoDto,
    @Headers('x-tenant-slug') tenantSlug?: string,
  ) {
    return this.citasService.bloquearTurno(data, tenantSlug);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Patch(':id/estado')
  async cambiarEstado(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEstadoCitaDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.citasService.cambiarEstado(id, dto.estado, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post(':id/cancelar')
  async cancelarCita(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.citasService.cancelarPorCliente(id, req.user);
  }
}
