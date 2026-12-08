import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { formatFechaPanama } from '../common/utils/panama-time.util';
import type { AuthUser } from '../common/types/authenticated-request.type';
import {
  CreateRegistroSaludDto,
  type TipoRegistroSalud,
} from './dto/create-registro-salud.dto';
import {
  esFechaCalendarioValida,
  extraerCampoTexto,
  formatearRegistroSalud,
  normalizarNombreSalud,
  sumarDiasFecha,
  validarIndustriaVeterinaria,
  type RegistroSaludItem,
} from './carnet-salud.utils';

const FECHA_MINIMA = '1990-01-01';
const CARNET_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,64}$/;

export type { RegistroSaludItem };

export interface ProximaDosisItem {
  registroId: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteNumeroExpediente: number;
  especie: string | null;
  clienteNombre: string | null;
  clienteTelefono: string;
  tipo: TipoRegistroSalud;
  nombre: string | null;
  fecha: string;
  proximaDosis: string;
  vencida: boolean;
  avisoEnviadoAt: Date | null;
}

export interface CarnetPublicoResponse {
  negocio: {
    nombre: string;
    telefono: string | null;
  };
  mascota: {
    nombre: string;
    numeroExpediente: number;
    especie: string | null;
    raza: string | null;
    sexo: string | null;
    color: string | null;
    fechaNacimiento: string | null;
    microchip: string | null;
    tieneFoto: boolean;
  };
  registros: Array<{
    tipo: TipoRegistroSalud;
    fecha: string;
    nombre: string | null;
    lote: string | null;
    pesoLb: number | null;
    temperaturaC: number | null;
    proximaDosis: string | null;
    externo: boolean;
    profesional: string | null;
  }>;
}

@Injectable()
export class RegistrosSaludService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  async crearRegistro(
    pacienteId: string,
    dto: CreateRegistroSaludDto,
    user: Pick<AuthUser, 'userId' | 'rol'>,
  ): Promise<RegistroSaludItem> {
    if (user.rol === 'recepcion' && dto.tipo !== 'control') {
      throw new ForbiddenException(
        'Recepción solo puede registrar controles de peso y temperatura.',
      );
    }

    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const [paciente] = await db
      .select({
        id: schema.pacientes.id,
        activo: schema.pacientes.activo,
      })
      .from(schema.pacientes)
      .where(
        and(
          eq(schema.pacientes.id, pacienteId),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      )
      .limit(1);

    if (!paciente) {
      throw new NotFoundException(
        `Paciente con ID ${pacienteId} no encontrado.`,
      );
    }

    if (!paciente.activo) {
      throw new BadRequestException(
        'No se pueden registrar eventos de salud en una mascota inactiva.',
      );
    }

    this.validarDatosRegistro(dto);

    const nombreLimpio = dto.nombre?.trim() || null;
    const loteLimpio = dto.lote?.trim() || null;
    const notasLimpias = dto.notas?.trim() || null;
    const fechaCaducidad = dto.fechaCaducidad?.trim() || null;
    const proximaDosis = dto.proximaDosis?.trim() || null;

    const [creado] = await db
      .insert(schema.registrosSalud)
      .values({
        tenantId,
        pacienteId,
        tipo: dto.tipo,
        fecha: dto.fecha.trim(),
        nombre: nombreLimpio,
        lote: loteLimpio,
        fechaCaducidad,
        pesoLb:
          dto.pesoLb !== undefined && dto.pesoLb !== null
            ? dto.pesoLb.toFixed(2)
            : null,
        temperaturaC:
          dto.temperaturaC !== undefined && dto.temperaturaC !== null
            ? dto.temperaturaC.toFixed(1)
            : null,
        proximaDosis,
        notas: notasLimpias,
        externo: Boolean(dto.externo),
        empleadoId: user.userId,
      })
      .returning();

    const [autor] = await db
      .select({ nombreCompleto: schema.usuarios.nombreCompleto })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, user.userId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      )
      .limit(1);

    return formatearRegistroSalud(creado, autor?.nombreCompleto ?? null);
  }

  async anularRegistro(
    id: string,
    user: Pick<AuthUser, 'userId' | 'rol'>,
  ): Promise<RegistroSaludItem> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const [existente] = await db
      .select()
      .from(schema.registrosSalud)
      .where(
        and(
          eq(schema.registrosSalud.id, id),
          eq(schema.registrosSalud.tenantId, tenantId),
        ),
      )
      .limit(1);

    if (!existente) {
      throw new NotFoundException(
        `Registro de salud con ID ${id} no encontrado.`,
      );
    }

    if (
      user.rol !== 'admin' &&
      (user.rol !== 'empleado' || existente.empleadoId !== user.userId)
    ) {
      throw new ForbiddenException(
        'Solo un administrador o el profesional autor puede anular este registro.',
      );
    }

    let fila = existente;
    if (existente.anuladoAt === null) {
      const [actualizado] = await db
        .update(schema.registrosSalud)
        .set({
          anuladoAt: new Date(),
          anuladoPor: user.userId,
        })
        .where(
          and(
            eq(schema.registrosSalud.id, id),
            eq(schema.registrosSalud.tenantId, tenantId),
          ),
        )
        .returning();
      if (actualizado) {
        fila = actualizado;
      }
    }

    const [autor] = await db
      .select({ nombreCompleto: schema.usuarios.nombreCompleto })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, fila.empleadoId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      )
      .limit(1);

    return formatearRegistroSalud(fila, autor?.nombreCompleto ?? null);
  }

  async marcarAviso(id: string): Promise<RegistroSaludItem> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const [existente] = await db
      .select()
      .from(schema.registrosSalud)
      .where(
        and(
          eq(schema.registrosSalud.id, id),
          eq(schema.registrosSalud.tenantId, tenantId),
        ),
      )
      .limit(1);

    if (!existente) {
      throw new NotFoundException(
        `Registro de salud con ID ${id} no encontrado.`,
      );
    }

    if (existente.anuladoAt !== null) {
      throw new BadRequestException(
        'No se puede registrar aviso sobre un registro anulado.',
      );
    }

    const [actualizado] = await db
      .update(schema.registrosSalud)
      .set({ avisoEnviadoAt: new Date() })
      .where(
        and(
          eq(schema.registrosSalud.id, id),
          eq(schema.registrosSalud.tenantId, tenantId),
        ),
      )
      .returning();

    const fila = actualizado ?? existente;
    const [autor] = await db
      .select({ nombreCompleto: schema.usuarios.nombreCompleto })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, fila.empleadoId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      )
      .limit(1);

    return formatearRegistroSalud(fila, autor?.nombreCompleto ?? null);
  }

  async obtenerProximas(dias = 30): Promise<ProximaDosisItem[]> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const hoy = formatFechaPanama(new Date());
    const fechaLimite = sumarDiasFecha(hoy, dias);

    const rows = await db
      .select({
        registroId: schema.registrosSalud.id,
        pacienteId: schema.registrosSalud.pacienteId,
        pacienteNombre: schema.pacientes.nombre,
        pacienteNumeroExpediente: schema.pacientes.numeroExpediente,
        camposPersonalizados: schema.pacientes.camposPersonalizados,
        clienteNombre: schema.clientes.nombreCompleto,
        clienteTelefono: schema.clientes.telefonoWhatsapp,
        tipo: schema.registrosSalud.tipo,
        nombre: schema.registrosSalud.nombre,
        fecha: schema.registrosSalud.fecha,
        proximaDosis: schema.registrosSalud.proximaDosis,
        avisoEnviadoAt: schema.registrosSalud.avisoEnviadoAt,
        createdAt: schema.registrosSalud.createdAt,
      })
      .from(schema.registrosSalud)
      .innerJoin(
        schema.pacientes,
        and(
          eq(schema.registrosSalud.pacienteId, schema.pacientes.id),
          eq(schema.registrosSalud.tenantId, schema.pacientes.tenantId),
        ),
      )
      .innerJoin(
        schema.clientes,
        and(
          eq(schema.pacientes.clienteId, schema.clientes.id),
          eq(schema.pacientes.tenantId, schema.clientes.tenantId),
        ),
      )
      .where(
        and(
          eq(schema.registrosSalud.tenantId, tenantId),
          isNull(schema.registrosSalud.anuladoAt),
          eq(schema.pacientes.activo, true),
        ),
      )
      .orderBy(
        desc(schema.registrosSalud.fecha),
        desc(schema.registrosSalud.createdAt),
        asc(schema.registrosSalud.id),
      );

    // Solo cuenta el registro no anulado más reciente de cada grupo
    // (paciente, tipo, nombre normalizado); si ese último no tiene próxima dosis
    // o su próxima dosis ya excede hoy + dias, la dosis previa queda superada.
    const masRecientePorGrupo = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const clave = `${row.pacienteId}|${row.tipo}|${normalizarNombreSalud(row.nombre)}`;
      if (!masRecientePorGrupo.has(clave)) {
        masRecientePorGrupo.set(clave, row);
      }
    }

    const resultado: ProximaDosisItem[] = [];
    for (const row of masRecientePorGrupo.values()) {
      if (!row.proximaDosis || row.proximaDosis > fechaLimite) {
        continue;
      }

      resultado.push({
        registroId: row.registroId,
        pacienteId: row.pacienteId,
        pacienteNombre: row.pacienteNombre,
        pacienteNumeroExpediente: row.pacienteNumeroExpediente,
        especie: extraerCampoTexto(
          row.camposPersonalizados as Record<string, unknown>,
          'especie',
        ),
        clienteNombre: row.clienteNombre ?? null,
        clienteTelefono: row.clienteTelefono,
        tipo: row.tipo as TipoRegistroSalud,
        nombre: row.nombre ?? null,
        fecha: row.fecha,
        proximaDosis: row.proximaDosis,
        vencida: row.proximaDosis < hoy,
        avisoEnviadoAt: row.avisoEnviadoAt ?? null,
      });
    }

    resultado.sort((a, b) => {
      const cmpFecha = a.proximaDosis.localeCompare(b.proximaDosis);
      if (cmpFecha !== 0) return cmpFecha;
      const cmpNombre = a.pacienteNombre.localeCompare(b.pacienteNombre);
      if (cmpNombre !== 0) return cmpNombre;
      return a.registroId.localeCompare(b.registroId);
    });

    return resultado;
  }

  async obtenerFotoCarnetPublico(slug: string, token: string): Promise<Buffer> {
    const noEncontrado = () => new NotFoundException('Carnet no encontrado.');
    if (
      !slug ||
      slug.length > 255 ||
      !token ||
      !CARNET_TOKEN_REGEX.test(token)
    ) {
      throw noEncontrado();
    }

    const tenantResult = await this.db.execute<{ id: string }>(
      sql`SELECT id FROM auth_get_tenant_by_slug(${slug})`,
    );
    const tenantId = tenantResult.rows[0]?.id;
    if (!tenantId) throw noEncontrado();

    return runInTenantScope(this.db, tenantId, async (tx) => {
      const [barberia] = await tx
        .select({
          industria: schema.barberias.industria,
          estado: schema.barberias.estado,
          bloqueadoPorPlataforma: schema.barberias.bloqueadoPorPlataforma,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId))
        .limit(1);

      if (
        !barberia ||
        barberia.estado !== 'activo' ||
        barberia.bloqueadoPorPlataforma ||
        barberia.industria !== 'veterinaria'
      ) {
        throw noEncontrado();
      }

      const [fila] = await tx
        .select({ imagen: schema.pacientesFotos.imagen })
        .from(schema.pacientes)
        .innerJoin(
          schema.pacientesFotos,
          and(
            eq(schema.pacientesFotos.pacienteId, schema.pacientes.id),
            eq(schema.pacientesFotos.tenantId, schema.pacientes.tenantId),
          ),
        )
        .where(
          and(
            eq(schema.pacientes.tenantId, tenantId),
            eq(schema.pacientes.carnetToken, token),
            eq(schema.pacientes.activo, true),
          ),
        )
        .limit(1);

      if (!fila) throw noEncontrado();
      return Buffer.from(fila.imagen);
    });
  }

  async obtenerCarnetPublico(
    slug: string,
    token: string,
  ): Promise<CarnetPublicoResponse> {
    if (
      !slug ||
      slug.length > 255 ||
      !token ||
      !CARNET_TOKEN_REGEX.test(token)
    ) {
      throw new NotFoundException('Carnet no encontrado.');
    }

    const tenantResult = await this.db.execute<{ id: string }>(
      sql`SELECT id FROM auth_get_tenant_by_slug(${slug})`,
    );
    const tenantId = tenantResult.rows[0]?.id;
    if (!tenantId) {
      throw new NotFoundException('Carnet no encontrado.');
    }

    return runInTenantScope(this.db, tenantId, async (tx) => {
      const [barberia] = await tx
        .select({
          nombreComercial: schema.barberias.nombreComercial,
          telefonoNegocio: schema.barberias.telefonoNegocio,
          industria: schema.barberias.industria,
          estado: schema.barberias.estado,
          bloqueadoPorPlataforma: schema.barberias.bloqueadoPorPlataforma,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId))
        .limit(1);

      if (
        !barberia ||
        barberia.estado !== 'activo' ||
        barberia.bloqueadoPorPlataforma ||
        barberia.industria !== 'veterinaria'
      ) {
        throw new NotFoundException('Carnet no encontrado.');
      }

      const [paciente] = await tx
        .select({
          id: schema.pacientes.id,
          nombre: schema.pacientes.nombre,
          numeroExpediente: schema.pacientes.numeroExpediente,
          camposPersonalizados: schema.pacientes.camposPersonalizados,
          tieneFoto: sql<boolean>`EXISTS (SELECT 1 FROM pacientes_fotos pf
            WHERE pf.tenant_id = ${schema.pacientes.tenantId}
              AND pf.paciente_id = ${schema.pacientes.id})`,
        })
        .from(schema.pacientes)
        .where(
          and(
            eq(schema.pacientes.tenantId, tenantId),
            eq(schema.pacientes.carnetToken, token),
            eq(schema.pacientes.activo, true),
          ),
        )
        .limit(1);

      if (!paciente) {
        throw new NotFoundException('Carnet no encontrado.');
      }

      const registros = await tx
        .select({
          tipo: schema.registrosSalud.tipo,
          fecha: schema.registrosSalud.fecha,
          nombre: schema.registrosSalud.nombre,
          lote: schema.registrosSalud.lote,
          pesoLb: schema.registrosSalud.pesoLb,
          temperaturaC: schema.registrosSalud.temperaturaC,
          proximaDosis: schema.registrosSalud.proximaDosis,
          externo: schema.registrosSalud.externo,
          empleadoNombre: schema.usuarios.nombreCompleto,
        })
        .from(schema.registrosSalud)
        .leftJoin(
          schema.usuarios,
          and(
            eq(schema.registrosSalud.empleadoId, schema.usuarios.id),
            eq(schema.registrosSalud.tenantId, schema.usuarios.tenantId),
          ),
        )
        .where(
          and(
            eq(schema.registrosSalud.tenantId, tenantId),
            eq(schema.registrosSalud.pacienteId, paciente.id),
            isNull(schema.registrosSalud.anuladoAt),
          ),
        )
        .orderBy(
          desc(schema.registrosSalud.fecha),
          desc(schema.registrosSalud.createdAt),
          asc(schema.registrosSalud.id),
        );

      const campos =
        (paciente.camposPersonalizados as Record<string, unknown>) ?? {};

      return {
        negocio: {
          nombre: barberia.nombreComercial,
          telefono: barberia.telefonoNegocio ?? null,
        },
        mascota: {
          nombre: paciente.nombre,
          numeroExpediente: paciente.numeroExpediente,
          especie: extraerCampoTexto(campos, 'especie'),
          raza: extraerCampoTexto(campos, 'raza'),
          sexo: extraerCampoTexto(campos, 'sexo'),
          color: extraerCampoTexto(campos, 'color'),
          fechaNacimiento: extraerCampoTexto(campos, 'fecha_nacimiento'),
          microchip: extraerCampoTexto(campos, 'microchip'),
          tieneFoto: Boolean(paciente.tieneFoto),
        },
        registros: registros.map((r) => ({
          tipo: r.tipo as TipoRegistroSalud,
          fecha: r.fecha,
          nombre: r.nombre ?? null,
          lote: r.lote ?? null,
          pesoLb: r.pesoLb !== null ? Number(r.pesoLb) : null,
          temperaturaC: r.temperaturaC !== null ? Number(r.temperaturaC) : null,
          proximaDosis: r.proximaDosis ?? null,
          externo: r.externo,
          profesional: r.externo ? null : (r.empleadoNombre ?? null),
        })),
      };
    });
  }

  private validarDatosRegistro(dto: CreateRegistroSaludDto): void {
    const fecha = dto.fecha?.trim();
    if (!fecha || !esFechaCalendarioValida(fecha)) {
      throw new BadRequestException(
        'La fecha del registro debe tener formato válido YYYY-MM-DD.',
      );
    }

    const hoyPanama = formatFechaPanama(new Date());
    if (fecha < FECHA_MINIMA || fecha > hoyPanama) {
      throw new BadRequestException(
        `La fecha del registro debe estar entre ${FECHA_MINIMA} y ${hoyPanama}.`,
      );
    }

    if (
      (dto.tipo === 'vacuna' || dto.tipo === 'desparasitacion') &&
      (!dto.nombre || dto.nombre.trim().length === 0)
    ) {
      throw new BadRequestException(
        'El nombre es obligatorio para vacunas y desparasitaciones.',
      );
    }

    if (dto.pesoLb !== undefined && dto.pesoLb !== null) {
      if (
        !Number.isFinite(dto.pesoLb) ||
        dto.pesoLb < 0.1 ||
        dto.pesoLb > 500
      ) {
        throw new BadRequestException(
          'El peso en lb debe estar entre 0.1 y 500.',
        );
      }
    }

    if (dto.temperaturaC !== undefined && dto.temperaturaC !== null) {
      if (
        !Number.isFinite(dto.temperaturaC) ||
        dto.temperaturaC < 30 ||
        dto.temperaturaC > 45
      ) {
        throw new BadRequestException(
          'La temperatura debe estar entre 30 y 45 °C.',
        );
      }
    }

    if (dto.tipo === 'control') {
      const tieneProxima =
        dto.proximaDosis !== undefined &&
        dto.proximaDosis !== null &&
        dto.proximaDosis.trim().length > 0;
      const tieneLote =
        dto.lote !== undefined &&
        dto.lote !== null &&
        dto.lote.trim().length > 0;
      const tieneCaducidad =
        dto.fechaCaducidad !== undefined &&
        dto.fechaCaducidad !== null &&
        dto.fechaCaducidad.trim().length > 0;

      if (tieneProxima || tieneLote || tieneCaducidad) {
        throw new BadRequestException(
          'Un control de peso o temperatura no puede incluir próxima dosis, lote ni fecha de caducidad.',
        );
      }
    }

    if (
      dto.tipo === 'control' &&
      (dto.pesoLb === undefined || dto.pesoLb === null) &&
      (dto.temperaturaC === undefined || dto.temperaturaC === null)
    ) {
      throw new BadRequestException(
        'En un control se debe registrar al menos el peso o la temperatura.',
      );
    }

    if (dto.fechaCaducidad !== undefined && dto.fechaCaducidad !== null) {
      const cad = dto.fechaCaducidad.trim();
      if (cad.length > 0 && !esFechaCalendarioValida(cad)) {
        throw new BadRequestException(
          'La fecha de caducidad debe tener formato válido YYYY-MM-DD.',
        );
      }
    }

    if (dto.proximaDosis !== undefined && dto.proximaDosis !== null) {
      const prox = dto.proximaDosis.trim();
      if (prox.length > 0) {
        if (!esFechaCalendarioValida(prox)) {
          throw new BadRequestException(
            'La fecha de próxima dosis debe tener formato válido YYYY-MM-DD.',
          );
        }
        if (prox <= fecha) {
          throw new BadRequestException(
            'La próxima dosis debe ser posterior a la fecha del registro.',
          );
        }
      }
    }
  }
}
