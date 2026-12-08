import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { TenantContext } from '../database/tenant/tenant-context';
import * as schema from '../database/schema';
import { eq, and, or, desc, ne, sql } from 'drizzle-orm';
import { CreateClienteDto } from './dto/create-cliente.dto';
import { UpdateClienteDto } from './dto/update-cliente.dto';
import { getPgErrorCode } from '../common/utils/pg-error.util';
import { ilikeSinTildes } from '../common/utils/busqueda-texto.util';
import {
  condicionCoincidenciaTelefonoDigitos,
  condicionesBusquedaTelefonoDigitos,
  normalizarTelefonoE164,
} from '../common/validators/telefono-whatsapp.validator';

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
  async create(dto: CreateClienteDto, opciones?: { omitirPrecheck?: boolean }) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const telefonoNormalizado =
      normalizarTelefonoE164(dto.telefonoWhatsapp) ??
      dto.telefonoWhatsapp.trim();

    if (!opciones?.omitirPrecheck) {
      const existente = await this.findIdByTelefonoExacto(telefonoNormalizado);
      if (existente) {
        throw new ConflictException(
          `Ya existe un cliente con el teléfono ${telefonoNormalizado}.`,
        );
      }
    }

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
            telefonoWhatsapp: telefonoNormalizado,
            nombreCompleto: dto.nombreCompleto,
            notasPreferencia: dto.notasPreferencia,
          })
          .returning();
      });

      return nuevoCliente;
    } catch (error: unknown) {
      if (getPgErrorCode(error) === '23505') {
        throw new ConflictException(
          `Ya existe un cliente con el teléfono ${telefonoNormalizado}.`,
        );
      }
      throw error;
    }
  }

  async findIdByTelefonoExacto(
    telefonoWhatsapp: string,
    excludeId?: string,
  ): Promise<{ id: string } | undefined> {
    const db = TenantContext.getDb();
    const condicionTelefono = condicionCoincidenciaTelefonoDigitos(
      schema.clientes.telefonoWhatsapp,
      telefonoWhatsapp,
    );
    return await db.query.clientes.findFirst({
      where: excludeId
        ? and(condicionTelefono, ne(schema.clientes.id, excludeId))
        : condicionTelefono,
      columns: { id: true },
    });
  }

  async findOrCreatePublico(dto: CreateClienteDto): Promise<{ id: string }> {
    const telefonoNormalizado =
      normalizarTelefonoE164(dto.telefonoWhatsapp) ??
      dto.telefonoWhatsapp.trim();
    const existente = await this.findIdByTelefonoExacto(telefonoNormalizado);
    if (existente) {
      return { id: existente.id };
    }

    try {
      const nuevo = await this.create(
        { ...dto, telefonoWhatsapp: telefonoNormalizado },
        { omitirPrecheck: true },
      );
      return { id: nuevo.id };
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        const concurrente =
          await this.findIdByTelefonoExacto(telefonoNormalizado);
        if (concurrente) {
          return { id: concurrente.id };
        }
      }
      throw error;
    }
  }

  async findAll(q?: string) {
    const db = TenantContext.getDb();
    const qTrimmed = q?.trim() ?? '';

    if (qTrimmed.length > 0) {
      const escapado = qTrimmed.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const patronTelefono = `%${escapado}%`;
      const condicionesTelefono = condicionesBusquedaTelefonoDigitos(
        schema.clientes.telefonoWhatsapp,
        qTrimmed,
      );
      return await db.query.clientes.findMany({
        where: or(
          ilikeSinTildes(schema.clientes.nombreCompleto, qTrimmed),
          ilikeSinTildes(schema.clientes.emailFacturacion, qTrimmed),
          sql`${schema.clientes.telefonoWhatsapp} ILIKE ${patronTelefono} ESCAPE '\\'`,
          ...condicionesTelefono,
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

    const telefonoLimpio =
      dto.telefonoWhatsapp !== undefined
        ? (normalizarTelefonoE164(dto.telefonoWhatsapp) ??
          dto.telefonoWhatsapp.trim())
        : undefined;

    if (telefonoLimpio !== undefined) {
      const duplicado = await this.findIdByTelefonoExacto(telefonoLimpio, id);
      if (duplicado && duplicado.id !== id) {
        throw new ConflictException(
          `Ya existe un cliente con el teléfono ${telefonoLimpio}.`,
        );
      }
    }

    try {
      // SAVEPOINT (nested transaction): si el update falla por teléfono duplicado (23505),
      // solo se revierte este punto y la transacción externa de TenantInterceptor no queda
      // abortada (25P02).
      const [clienteActualizado] = await db.transaction((tx) => {
        return tx
          .update(schema.clientes)
          .set({
            ...(telefonoLimpio !== undefined && {
              telefonoWhatsapp: telefonoLimpio,
            }),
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
          .where(
            and(
              eq(schema.clientes.id, id),
              eq(schema.clientes.tenantId, tenantId),
            ),
          )
          .returning();
      });

      return clienteActualizado;
    } catch (error: unknown) {
      if (getPgErrorCode(error) === '23505') {
        throw new ConflictException(
          `Ya existe un cliente con el teléfono ${telefonoLimpio}.`,
        );
      }
      throw error;
    }
  }
}
