import {
  BadRequestException,
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TenantContext } from '../database/tenant/tenant-context';
import * as schema from '../database/schema';
import { eq, and, desc } from 'drizzle-orm';
import { CreateNotaClinicaDto } from './dto/create-nota-clinica.dto';
import { validarAccesoClinico, type UsuarioClinico } from './acceso-clinico';

@Injectable()
export class NotasClinicasService {
  /**
   * El autor (empleadoId) siempre se deriva del usuario autenticado, nunca del
   * DTO del cliente. Append-only: corregir es registrar otra nota.
   */
  async create(dto: CreateNotaClinicaDto, user: UsuarioClinico) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const { veterinaria } = await validarAccesoClinico(db, tenantId, user);

    if (!veterinaria && !dto.citaId) {
      throw new BadRequestException(
        'La nota clínica debe estar ligada a una cita.',
      );
    }
    if (
      !dto.motivo &&
      !dto.diagnostico &&
      !dto.tratamiento &&
      !dto.proximaRevisionEn
    ) {
      throw new BadRequestException('La consulta está vacía.');
    }

    const [paciente] = await db
      .select({ id: schema.pacientes.id })
      .from(schema.pacientes)
      .where(
        and(
          eq(schema.pacientes.id, dto.pacienteId),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      );
    if (!paciente) {
      throw new NotFoundException('Paciente no encontrado.');
    }

    let motivoCita: string | null = null;
    if (dto.citaId) {
      const [cita] = await db
        .select({
          pacienteId: schema.citas.pacienteId,
          notas: schema.citas.notas,
        })
        .from(schema.citas)
        .where(
          and(
            eq(schema.citas.id, dto.citaId),
            eq(schema.citas.tenantId, tenantId),
          ),
        );
      if (!cita) {
        throw new NotFoundException('Cita no encontrada.');
      }
      if (cita.pacienteId !== dto.pacienteId) {
        throw new BadRequestException('La cita es de otro paciente.');
      }
      motivoCita = cita.notas;
    }

    const [nuevaNota] = await db
      .insert(schema.notasClinicas)
      .values({
        tenantId,
        citaId: dto.citaId,
        pacienteId: dto.pacienteId,
        empleadoId: user.userId,
        motivo: dto.motivo ?? motivoCita,
        diagnostico: dto.diagnostico,
        tratamiento: dto.tratamiento,
        proximaRevisionEn: dto.proximaRevisionEn,
      })
      .returning();

    return nuevaNota;
  }

  /** Historia clínica de una mascota (solo veterinaria: dirección y veterinarios). */
  async findByPaciente(pacienteId: string, user: UsuarioClinico) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const { veterinaria } = await validarAccesoClinico(db, tenantId, user);
    if (!veterinaria) {
      throw new ForbiddenException(
        'La historia clínica compartida es solo para veterinarias.',
      );
    }

    return db
      .select({
        id: schema.notasClinicas.id,
        citaId: schema.notasClinicas.citaId,
        motivo: schema.notasClinicas.motivo,
        diagnostico: schema.notasClinicas.diagnostico,
        tratamiento: schema.notasClinicas.tratamiento,
        proximaRevisionEn: schema.notasClinicas.proximaRevisionEn,
        createdAt: schema.notasClinicas.createdAt,
        empleadoNombre: schema.usuarios.nombreCompleto,
      })
      .from(schema.notasClinicas)
      .leftJoin(
        schema.usuarios,
        eq(schema.notasClinicas.empleadoId, schema.usuarios.id),
      )
      .where(
        and(
          eq(schema.notasClinicas.tenantId, tenantId),
          eq(schema.notasClinicas.pacienteId, pacienteId),
        ),
      )
      .orderBy(desc(schema.notasClinicas.createdAt));
  }

  /**
   * Nota vigente (la más reciente) de una cita. Fuera de veterinaria solo la ve
   * su autor; el admin usa findMetadataByPaciente() (ver diseño en
   * docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase3_DatosPorVertical.md §4).
   */
  async findFullByCita(citaId: string, user: UsuarioClinico) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const { veterinaria } = await validarAccesoClinico(db, tenantId, user);
    const nota = await db.query.notasClinicas.findFirst({
      where: eq(schema.notasClinicas.citaId, citaId),
      orderBy: [desc(schema.notasClinicas.createdAt)],
    });

    if (!nota) {
      throw new NotFoundException('No existe una nota clínica para esta cita.');
    }

    if (!veterinaria && nota.empleadoId !== user.userId) {
      throw new ForbiddenException(
        'Solo el profesional que atendió esta cita puede ver el contenido clínico.',
      );
    }

    return nota;
  }

  /**
   * Historial Clínico del profesional autenticado (Fase 6-E): las notas que él
   * mismo escribió, con contenido completo.
   */
  async findMisNotas(user: UsuarioClinico) {
    const db = TenantContext.getDb();
    await validarAccesoClinico(db, TenantContext.getTenantId(), user);

    return await db.query.notasClinicas.findMany({
      where: eq(schema.notasClinicas.empleadoId, user.userId),
      orderBy: [desc(schema.notasClinicas.createdAt)],
      with: {
        paciente: {
          columns: { nombre: true },
          with: { cliente: { columns: { nombreCompleto: true } } },
        },
        cita: { columns: { inicioEstimado: true, notas: true } },
      },
    });
  }

  /**
   * Vista de admin: metadata de auditoría (existe, cuándo, quién la escribió),
   * nunca diagnóstico/tratamiento.
   */
  async findMetadataByPaciente(pacienteId: string) {
    const db = TenantContext.getDb();

    const notas = await db
      .select({
        id: schema.notasClinicas.id,
        citaId: schema.notasClinicas.citaId,
        empleadoId: schema.notasClinicas.empleadoId,
        empleadoNombre: schema.usuarios.nombreCompleto,
        proximaRevisionEn: schema.notasClinicas.proximaRevisionEn,
        createdAt: schema.notasClinicas.createdAt,
      })
      .from(schema.notasClinicas)
      .leftJoin(
        schema.usuarios,
        eq(schema.notasClinicas.empleadoId, schema.usuarios.id),
      )
      .where(eq(schema.notasClinicas.pacienteId, pacienteId))
      .orderBy(desc(schema.notasClinicas.createdAt));

    return notas;
  }
}
