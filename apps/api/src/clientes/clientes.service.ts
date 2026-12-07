import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { TenantContext } from '../database/tenant/tenant-context';
import * as schema from '../database/schema';
import { eq, and, or, ilike, desc } from 'drizzle-orm';
import { CreateClienteDto } from './dto/create-cliente.dto';
import { UpdateClienteDto } from './dto/update-cliente.dto';
import { getPgErrorCode } from '../common/utils/pg-error.util';

const CITA_HISTORIAL_COLUMNS = {
  id: true,
  tenantId: true,
  clienteId: true,
  empleadoId: true,
  servicioId: true,
  comboId: true,
  pacienteId: true,
  grupoReservaId: true,
  inicioEstimado: true,
  finEstimado: true,
  inicioReal: true,
  finReal: true,
  origen: true,
  estado: true,
  idempotencyKey: true,
  notas: true,
  confirmada: true,
  confirmacionSolicitadaEn: true,
  createdAt: true,
} as const;

@Injectable()
export class ClientesService {
  async create(dto: CreateClienteDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    try {
      // SAVEPOINT (nested transaction): si el insert falla por teléfono duplicado,
      // solo se revierte este punto, no la transacción externa — así el caller
      // (ver ClientesController.createPublico) puede seguir consultando en la
      // misma tx para buscar el cliente existente en vez de heredar una tx abortada.
      const [nuevoCliente] = await db.transaction((tx) => {
        return tx
          .insert(schema.clientes)
          .values({
            tenantId,
            telefonoWhatsapp: dto.telefonoWhatsapp,
            nombreCompleto: dto.nombreCompleto,
            notasPreferencia: dto.notasPreferencia,
          })
          .returning();
      });

      return nuevoCliente;
    } catch (error: unknown) {
      if (getPgErrorCode(error) === '23505') {
        throw new ConflictException(
          `Ya existe un cliente con el teléfono ${dto.telefonoWhatsapp}.`,
        );
      }
      throw error;
    }
  }

  async findIdByTelefonoExacto(
    telefonoWhatsapp: string,
  ): Promise<{ id: string } | undefined> {
    const db = TenantContext.getDb();
    return await db.query.clientes.findFirst({
      where: eq(schema.clientes.telefonoWhatsapp, telefonoWhatsapp),
      columns: { id: true },
    });
  }

  async findOrCreatePublico(dto: CreateClienteDto): Promise<{ id: string }> {
    const existente = await this.findIdByTelefonoExacto(dto.telefonoWhatsapp);
    if (existente) {
      return { id: existente.id };
    }

    try {
      const nuevo = await this.create(dto);
      return { id: nuevo.id };
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        const concurrente = await this.findIdByTelefonoExacto(
          dto.telefonoWhatsapp,
        );
        if (concurrente) {
          return { id: concurrente.id };
        }
      }
      throw error;
    }
  }

  async findAll(q?: string) {
    const db = TenantContext.getDb();

    if (q) {
      return await db.query.clientes.findMany({
        where: or(
          ilike(schema.clientes.nombreCompleto, `%${q}%`),
          ilike(schema.clientes.telefonoWhatsapp, `%${q}%`),
        ),
        orderBy: [desc(schema.clientes.createdAt)],
      });
    }

    return await db.query.clientes.findMany({
      orderBy: [desc(schema.clientes.createdAt)],
    });
  }

  async findOne(id: string) {
    const db = TenantContext.getDb();
    const cliente = await db.query.clientes.findFirst({
      where: eq(schema.clientes.id, id),
    });

    if (!cliente) {
      throw new NotFoundException(`Cliente con ID ${id} no encontrado.`);
    }

    return cliente;
  }

  /**
   * Fechas de inasistencia del cliente (ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §5)
   * — respalda el badge de ausenciasStrikes con el detalle real, no solo el contador.
   */
  async obtenerInasistencias(id: string) {
    await this.findOne(id);
    const db = TenantContext.getDb();

    return db.query.inasistencias.findMany({
      where: eq(schema.inasistencias.clienteId, id),
      orderBy: [desc(schema.inasistencias.fecha)],
    });
  }

  /**
   * Historial de citas del cliente para el Perfil de Cliente (Fase 6-D) — incluye
   * servicio/combo, empleado y el monto cobrado si la cita ya tiene transacción
   * asociada (relación citas.transaccion ya definida en el schema).
   */
  async obtenerHistorialCitas(id: string) {
    await this.findOne(id);
    const db = TenantContext.getDb();

    const historial = await db.query.citas.findMany({
      where: eq(schema.citas.clienteId, id),
      orderBy: [desc(schema.citas.inicioEstimado)],
      columns: CITA_HISTORIAL_COLUMNS,
      with: {
        empleado: { columns: { nombreCompleto: true } },
        servicio: { columns: { nombre: true } },
        combo: { columns: { nombre: true } },
        transaccion: { columns: { totalFacturado: true, metodoPago: true } },
      },
    });

    return historial.map((item) => {
      const {
        tokenCliente: _tokenCliente,
        tokenExpiraEn: _tokenExpiraEn,
        ...cita
      } = item as typeof item & {
        tokenCliente?: unknown;
        tokenExpiraEn?: unknown;
      };
      void _tokenCliente;
      void _tokenExpiraEn;
      return cita;
    });
  }

  async update(id: string, dto: UpdateClienteDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    await this.findOne(id);

    if (dto.empleadoFrecuenteId) {
      const [empleado] = await db
        .select({ id: schema.usuarios.id })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.id, dto.empleadoFrecuenteId),
            eq(schema.usuarios.tenantId, tenantId),
            eq(schema.usuarios.activo, true),
          ),
        );
      if (!empleado) {
        throw new NotFoundException('Empleado no encontrado o inactivo.');
      }
    }

    const [clienteActualizado] = await db
      .update(schema.clientes)
      .set({
        ...(dto.nombreCompleto !== undefined && {
          nombreCompleto: dto.nombreCompleto,
        }),
        ...(dto.emailFacturacion !== undefined && {
          emailFacturacion: dto.emailFacturacion,
        }),
        ...(dto.notasPreferencia !== undefined && {
          notasPreferencia: dto.notasPreferencia,
        }),
        ...(dto.empleadoFrecuenteId !== undefined && {
          empleadoFrecuenteId: dto.empleadoFrecuenteId,
        }),
        ...(dto.bloqueado !== undefined && { bloqueado: dto.bloqueado }),
        ...(dto.aceptaMarketing !== undefined && {
          aceptaMarketing: dto.aceptaMarketing,
        }),
      })
      .where(eq(schema.clientes.id, id))
      .returning();

    return clienteActualizado;
  }
}
