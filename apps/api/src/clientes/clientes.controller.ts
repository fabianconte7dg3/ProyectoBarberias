import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  Headers,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { ClientesService } from './clientes.service';
import { CreateClienteDto } from './dto/create-cliente.dto';
import { UpdateClienteDto } from './dto/update-cliente.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Throttle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { runInTenantScope } from '../database/tenant/tenant.utils';

@Controller('clientes')
export class ClientesController {
  constructor(
    private readonly clientesService: ClientesService,
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Public()
  @Post('publico')
  async createPublico(
    @Body() dto: CreateClienteDto,
    @Headers('x-tenant-slug') tenantSlug: string,
  ): Promise<{ id: string }> {
    const slug = tenantSlug || 'barberia-demo';
    const tenantResult = await this.db.execute(
      sql`SELECT id FROM auth_get_tenant_by_slug(${slug})`,
    );
    const tenantId = tenantResult.rows[0]?.id as string;
    if (!tenantId) throw new NotFoundException('Negocio no encontrado');

    return runInTenantScope(this.db, tenantId, async () => {
      const cliente = await this.clientesService.findOrCreatePublico(dto);
      return { id: cliente.id };
    });
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Post()
  create(@Body() dto: CreateClienteDto) {
    return this.clientesService.create(dto);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get()
  findAll(@Query('q') q?: string) {
    return this.clientesService.findAll(q);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.clientesService.findOne(id);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get(':id/inasistencias')
  obtenerInasistencias(@Param('id') id: string) {
    return this.clientesService.obtenerInasistencias(id);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Get(':id/citas')
  obtenerHistorialCitas(@Param('id') id: string) {
    return this.clientesService.obtenerHistorialCitas(id);
  }

  @Roles('admin', 'recepcion')
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateClienteDto) {
    return this.clientesService.update(id, dto);
  }
}
