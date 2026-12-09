import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import * as schema from '../database/schema';
import { TenantContext } from '../database/tenant/tenant-context';
import { AuditService } from '../audit/audit.service';
import { formatFechaPanama } from '../common/utils/panama-time.util';
import { extraerCampoTexto } from '../registros-salud/carnet-salud.utils';
import {
  validarAccesoClinico,
  type UsuarioClinico,
} from '../notas-clinicas/acceso-clinico';
import { CreateRecetaDto } from './dto/create-receta.dto';

const RECETA_COLUMNS = {
  id: schema.recetas.id,
  pacienteId: schema.recetas.pacienteId,
  notaId: schema.recetas.notaId,
  fecha: schema.recetas.fecha,
  medicamentos: schema.recetas.medicamentos,
  indicaciones: schema.recetas.indicaciones,
  anuladaAt: schema.recetas.anuladaAt,
  createdAt: schema.recetas.createdAt,
  empleadoNombre: schema.usuarios.nombreCompleto,
};

/** Recetas veterinarias: nunca se exponen en el carnet ni en rutas públicas. */
@Injectable()
export class RecetasService {
  constructor(private readonly auditService: AuditService) {}

  private async contexto(user: UsuarioClinico) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const { veterinaria } = await validarAccesoClinico(db, tenantId, user);
    if (!veterinaria) {
      throw new ForbiddenException(
        'Las recetas solo están disponibles para veterinarias.',
      );
    }
    return { db, tenantId };
  }

  async create(dto: CreateRecetaDto, user: UsuarioClinico) {
    const { db, tenantId } = await this.contexto(user);

    const [paciente] = await db
      .select({ activo: schema.pacientes.activo })
      .from(schema.pacientes)
      .where(
        and(
          eq(schema.pacientes.id, dto.pacienteId),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      );
    if (!paciente) throw new NotFoundException('Paciente no encontrado.');
    if (!paciente.activo) {
      throw new BadRequestException(
        'No se puede recetar a una mascota inactiva.',
      );
    }

    if (dto.notaId) {
      const [nota] = await db
        .select({ pacienteId: schema.notasClinicas.pacienteId })
        .from(schema.notasClinicas)
        .where(
          and(
            eq(schema.notasClinicas.id, dto.notaId),
            eq(schema.notasClinicas.tenantId, tenantId),
          ),
        );
      if (!nota) throw new NotFoundException('Consulta no encontrada.');
      if (nota.pacienteId !== dto.pacienteId) {
        throw new BadRequestException('La consulta es de otro paciente.');
      }
    }

    const [creada] = await db
      .insert(schema.recetas)
      .values({
        tenantId,
        pacienteId: dto.pacienteId,
        notaId: dto.notaId,
        empleadoId: user.userId,
        fecha: formatFechaPanama(new Date()),
        medicamentos: dto.medicamentos.map((m) => ({ ...m })),
        indicaciones: dto.indicaciones,
      })
      .returning({ id: schema.recetas.id });

    return creada;
  }

  async findByPaciente(pacienteId: string, user: UsuarioClinico) {
    const { db, tenantId } = await this.contexto(user);

    return db
      .select(RECETA_COLUMNS)
      .from(schema.recetas)
      .leftJoin(
        schema.usuarios,
        eq(schema.recetas.empleadoId, schema.usuarios.id),
      )
      .where(
        and(
          eq(schema.recetas.tenantId, tenantId),
          eq(schema.recetas.pacienteId, pacienteId),
        ),
      )
      .orderBy(desc(schema.recetas.createdAt));
  }

  /** Todo lo que necesita la receta impresa. */
  async findOne(id: string, user: UsuarioClinico) {
    const { db, tenantId } = await this.contexto(user);

    const [fila] = await db
      .select({
        receta: RECETA_COLUMNS,
        registroProfesional: schema.usuarios.registroProfesional,
        mascota: {
          nombre: schema.pacientes.nombre,
          numeroExpediente: schema.pacientes.numeroExpediente,
          campos: schema.pacientes.camposPersonalizados,
        },
        dueno: {
          nombre: schema.clientes.nombreCompleto,
          telefono: schema.clientes.telefonoWhatsapp,
        },
        negocio: {
          nombre: schema.barberias.nombreComercial,
          telefono: schema.barberias.telefonoNegocio,
          direccion: schema.barberias.direccion,
          ruc: schema.barberias.ruc,
        },
      })
      .from(schema.recetas)
      .innerJoin(
        schema.usuarios,
        eq(schema.recetas.empleadoId, schema.usuarios.id),
      )
      .innerJoin(
        schema.pacientes,
        eq(schema.recetas.pacienteId, schema.pacientes.id),
      )
      .innerJoin(
        schema.clientes,
        eq(schema.pacientes.clienteId, schema.clientes.id),
      )
      .innerJoin(
        schema.barberias,
        eq(schema.recetas.tenantId, schema.barberias.id),
      )
      .where(
        and(eq(schema.recetas.id, id), eq(schema.recetas.tenantId, tenantId)),
      );
    if (!fila) throw new NotFoundException('Receta no encontrada.');

    const { campos, ...mascota } = fila.mascota;
    return {
      ...fila.receta,
      negocio: fila.negocio,
      mascota: {
        ...mascota,
        especie: extraerCampoTexto(
          campos as Record<string, unknown>,
          'especie',
        ),
      },
      dueno: fila.dueno,
      profesional: {
        nombre: fila.receta.empleadoNombre,
        registroProfesional: fila.registroProfesional,
      },
    };
  }

  async anular(
    id: string,
    user: UsuarioClinico,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    const { db, tenantId } = await this.contexto(user);
    const esta = and(
      eq(schema.recetas.id, id),
      eq(schema.recetas.tenantId, tenantId),
    );

    const [anulada] = await db
      .update(schema.recetas)
      .set({ anuladaAt: new Date(), anuladaPor: user.userId })
      .where(and(esta, isNull(schema.recetas.anuladaAt)))
      .returning({
        anuladaAt: schema.recetas.anuladaAt,
        pacienteId: schema.recetas.pacienteId,
      });

    if (anulada) {
      // Sin medicamentos ni indicaciones: la auditoría no lleva contenido clínico.
      await this.auditService.logAction({
        tenantId,
        usuarioId: user.userId,
        tablaAfectada: 'recetas',
        registroId: id,
        accion: 'anular_receta',
        payloadDespues: { pacienteId: anulada.pacienteId },
        ipOrigen,
        userAgent,
      });
      return { id, anuladaAt: anulada.anuladaAt };
    }

    const [existente] = await db
      .select({ anuladaAt: schema.recetas.anuladaAt })
      .from(schema.recetas)
      .where(esta);
    if (!existente) throw new NotFoundException('Receta no encontrada.');
    return { id, anuladaAt: existente.anuladaAt };
  }
}
