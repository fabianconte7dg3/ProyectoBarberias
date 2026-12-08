import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { TenantContext } from '../database/tenant/tenant-context';
import * as schema from '../database/schema';
import { formatFechaPanama } from '../common/utils/panama-time.util';
import {
  esFechaCalendarioValida,
  extraerCampoTexto,
  FICHA_CAMPOS_CLAVES,
  formatearRegistroSalud,
  validarIndustriaVeterinaria,
  type RegistroSaludItem,
} from '../registros-salud/carnet-salud.utils';
import { ilikeSinTildes } from '../common/utils/busqueda-texto.util';
import { CreatePacienteDto } from './dto/create-paciente.dto';
import { UpdatePacienteDto } from './dto/update-paciente.dto';
import { BuscarPacientesDto } from './dto/buscar-pacientes.dto';
import { UpdateFichaPacienteDto } from './dto/update-ficha-paciente.dto';
import { sanearJpeg } from './foto-jpeg.util';

const FECHA_NACIMIENTO_MINIMA = '1900-01-01';
const MAX_INT4 = 2_147_483_647;

/**
 * Interpreta una búsqueda de expediente en formatos como «EXP-0007», «exp7» o «7».
 * Devuelve `null` si no es un entero positivo válido de 32 bits (ej. teléfonos largos).
 */
export function parsearNumeroExpedienteBusqueda(q: string): number | null {
  const limpio = q.trim();
  const match = /^(?:exp[\s-]*)?0*(\d+)$/i.exec(limpio);
  if (!match) return null;
  const digits = match[1];
  if (digits.length > 10) return null;
  const num = Number(digits);
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_INT4) {
    return null;
  }
  return num;
}

const PACIENTE_PUBLIC_COLUMNS = {
  id: true,
  tenantId: true,
  clienteId: true,
  nombre: true,
  numeroExpediente: true,
  camposPersonalizados: true,
  activo: true,
  createdAt: true,
} as const;

const PACIENTE_RETURNING_COLUMNS = {
  id: schema.pacientes.id,
  tenantId: schema.pacientes.tenantId,
  clienteId: schema.pacientes.clienteId,
  nombre: schema.pacientes.nombre,
  numeroExpediente: schema.pacientes.numeroExpediente,
  camposPersonalizados: schema.pacientes.camposPersonalizados,
  activo: schema.pacientes.activo,
  createdAt: schema.pacientes.createdAt,
};

function omitCarnetToken<T extends Record<string, unknown>>(
  row: T,
): Omit<T, 'carnetToken'> {
  const { carnetToken: _carnetToken, ...rest } = row as T & {
    carnetToken?: unknown;
  };
  void _carnetToken;
  return rest;
}

export interface PacienteBusquedaItem {
  id: string;
  nombre: string;
  numeroExpediente: number;
  especie: string | null;
  raza: string | null;
  clienteId: string;
  clienteNombre: string | null;
  clienteTelefono: string;
  ultimaVisita: string | null;
  tieneFoto: boolean;
}

export interface PacienteFichaResponse {
  paciente: {
    id: string;
    nombre: string;
    numeroExpediente: number;
    activo: boolean;
    tieneEnlaceCarnet: boolean;
    tieneFoto: boolean;
    especie: string | null;
    raza: string | null;
    alergias: string | null;
    sexo: string | null;
    color: string | null;
    fecha_nacimiento: string | null;
    microchip: string | null;
    habitat: string | null;
    observaciones: string | null;
  };
  cliente: {
    id: string;
    nombre: string | null;
    telefono: string;
  };
  registros: RegistroSaludItem[];
}

@Injectable()
export class PacientesService {
  async create(dto: CreatePacienteDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const [cliente] = await db
      .select({ id: schema.clientes.id })
      .from(schema.clientes)
      .where(
        and(
          eq(schema.clientes.id, dto.clienteId),
          eq(schema.clientes.tenantId, tenantId),
        ),
      );

    if (!cliente) {
      throw new NotFoundException('Cliente no encontrado.');
    }

    const [nuevoPaciente] = await db
      .insert(schema.pacientes)
      .values({
        tenantId,
        clienteId: dto.clienteId,
        nombre: dto.nombre,
        camposPersonalizados: dto.camposPersonalizados ?? {},
      })
      .returning(PACIENTE_RETURNING_COLUMNS);

    return omitCarnetToken(nuevoPaciente);
  }

  async findAllByCliente(clienteId: string) {
    const db = TenantContext.getDb();

    const rows = await db.query.pacientes.findMany({
      where: and(
        eq(schema.pacientes.clienteId, clienteId),
        eq(schema.pacientes.activo, true),
      ),
      columns: PACIENTE_PUBLIC_COLUMNS,
      orderBy: [desc(schema.pacientes.createdAt)],
    });

    return rows.map((row) => omitCarnetToken(row));
  }

  private async findOneInternal(id: string) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const paciente = await db.query.pacientes.findFirst({
      where: and(
        eq(schema.pacientes.id, id),
        eq(schema.pacientes.tenantId, tenantId),
      ),
    });

    if (!paciente) {
      throw new NotFoundException(`Paciente con ID ${id} no encontrado.`);
    }

    return paciente;
  }

  async findOne(id: string) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const paciente = await db.query.pacientes.findFirst({
      where: and(
        eq(schema.pacientes.id, id),
        eq(schema.pacientes.tenantId, tenantId),
      ),
      columns: PACIENTE_PUBLIC_COLUMNS,
    });

    if (!paciente) {
      throw new NotFoundException(`Paciente con ID ${id} no encontrado.`);
    }

    return omitCarnetToken(paciente);
  }

  async update(id: string, dto: UpdatePacienteDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    await this.findOneInternal(id);

    const [pacienteActualizado] = await db
      .update(schema.pacientes)
      .set({
        ...(dto.nombre !== undefined && { nombre: dto.nombre }),
        ...(dto.camposPersonalizados !== undefined && {
          camposPersonalizados: dto.camposPersonalizados,
        }),
        ...(dto.activo !== undefined && { activo: dto.activo }),
      })
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      )
      .returning(PACIENTE_RETURNING_COLUMNS);

    return omitCarnetToken(pacienteActualizado);
  }

  async buscarVeterinaria(
    query: BuscarPacientesDto,
  ): Promise<{ total: number; items: PacienteBusquedaItem[] }> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const limite = query.limite ?? 25;
    const desde = query.desde ?? 0;
    const qTrimmed = query.q?.trim() ?? '';

    const condiciones = [
      eq(schema.pacientes.tenantId, tenantId),
      eq(schema.pacientes.activo, true),
    ];

    if (qTrimmed.length > 0) {
      const escapado = qTrimmed.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const patron = `%${escapado}%`;
      const expedienteBuscado = parsearNumeroExpedienteBusqueda(qTrimmed);
      const condicionesBusqueda = [
        ilikeSinTildes(schema.pacientes.nombre, qTrimmed),
        ilikeSinTildes(schema.clientes.nombreCompleto, qTrimmed),
        sql`${schema.clientes.telefonoWhatsapp} ILIKE ${patron} ESCAPE '\\'`,
        sql`${schema.pacientes.camposPersonalizados}->>'microchip' ILIKE ${patron} ESCAPE '\\'`,
      ];
      // Un teléfono escrito con guiones, espacios o +507 se compara solo por dígitos.
      const digitos = qTrimmed.replace(/\D/g, '');
      if (/^\+?[\d\s().-]+$/.test(qTrimmed) && digitos.length >= 4) {
        condicionesBusqueda.push(
          sql`regexp_replace(${schema.clientes.telefonoWhatsapp}, '[^0-9]', '', 'g') LIKE ${`%${digitos}%`}`,
        );
      }
      if (expedienteBuscado !== null) {
        condicionesBusqueda.push(
          eq(schema.pacientes.numeroExpediente, expedienteBuscado),
        );
      }
      const filtroTexto = or(...condicionesBusqueda);
      if (filtroTexto) {
        condiciones.push(filtroTexto);
      }
    }

    const whereExpr = and(...condiciones);

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.pacientes)
      .innerJoin(
        schema.clientes,
        and(
          eq(schema.pacientes.clienteId, schema.clientes.id),
          eq(schema.pacientes.tenantId, schema.clientes.tenantId),
        ),
      )
      .where(whereExpr);

    const total = countRow?.total ?? 0;
    if (total === 0 || desde >= total) {
      return { total, items: [] };
    }

    const ultimaVisitaExpr = sql<string | null>`GREATEST(
      (SELECT MAX(rs.fecha) FROM registros_salud rs
       WHERE rs.tenant_id = ${schema.pacientes.tenantId}
         AND rs.paciente_id = ${schema.pacientes.id}
         AND rs.anulado_at IS NULL
         AND rs.externo = false),
      (SELECT MAX((c.inicio_estimado AT TIME ZONE 'America/Panama')::date) FROM citas c
       WHERE c.tenant_id = ${schema.pacientes.tenantId}
         AND c.paciente_id = ${schema.pacientes.id}
         AND c.estado = 'completada')
    )::text`;

    const tieneFotoExpr = sql<boolean>`EXISTS (SELECT 1 FROM pacientes_fotos pf
      WHERE pf.tenant_id = ${schema.pacientes.tenantId}
        AND pf.paciente_id = ${schema.pacientes.id})`;

    const rows = await db
      .select({
        id: schema.pacientes.id,
        nombre: schema.pacientes.nombre,
        numeroExpediente: schema.pacientes.numeroExpediente,
        camposPersonalizados: schema.pacientes.camposPersonalizados,
        clienteId: schema.clientes.id,
        clienteNombre: schema.clientes.nombreCompleto,
        clienteTelefono: schema.clientes.telefonoWhatsapp,
        ultimaVisita: ultimaVisitaExpr,
        tieneFoto: tieneFotoExpr,
      })
      .from(schema.pacientes)
      .innerJoin(
        schema.clientes,
        and(
          eq(schema.pacientes.clienteId, schema.clientes.id),
          eq(schema.pacientes.tenantId, schema.clientes.tenantId),
        ),
      )
      .where(whereExpr)
      .orderBy(
        asc(schema.pacientes.nombre),
        desc(schema.pacientes.createdAt),
        asc(schema.pacientes.id),
      )
      .limit(limite)
      .offset(desde);

    const items: PacienteBusquedaItem[] = rows.map((row) => {
      const campos =
        (row.camposPersonalizados as Record<string, unknown>) ?? {};
      return {
        id: row.id,
        nombre: row.nombre,
        numeroExpediente: row.numeroExpediente,
        especie: extraerCampoTexto(campos, 'especie'),
        raza: extraerCampoTexto(campos, 'raza'),
        clienteId: row.clienteId,
        clienteNombre: row.clienteNombre ?? null,
        clienteTelefono: row.clienteTelefono,
        ultimaVisita: row.ultimaVisita ?? null,
        tieneFoto: Boolean(row.tieneFoto),
      };
    });

    return { total, items };
  }

  private async validarPacienteParaFoto(id: string, escritura: boolean) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const [paciente] = await db
      .select({ id: schema.pacientes.id, activo: schema.pacientes.activo })
      .from(schema.pacientes)
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      )
      .limit(1);

    if (!paciente) {
      throw new NotFoundException(`Paciente con ID ${id} no encontrado.`);
    }
    if (escritura && !paciente.activo) {
      throw new BadRequestException(
        'No se puede modificar la foto de una mascota inactiva.',
      );
    }
    return { db, tenantId };
  }

  async guardarFoto(
    id: string,
    archivo: Buffer | undefined,
    usuarioId: string,
  ): Promise<{ tieneFoto: true }> {
    if (!archivo || archivo.length === 0) {
      throw new BadRequestException(
        'Debes adjuntar una imagen JPEG en el campo "file".',
      );
    }
    const { db, tenantId } = await this.validarPacienteParaFoto(id, true);
    const limpia = sanearJpeg(archivo);

    await db
      .insert(schema.pacientesFotos)
      .values({
        pacienteId: id,
        tenantId,
        imagen: limpia,
        subidoPor: usuarioId,
      })
      .onConflictDoUpdate({
        target: schema.pacientesFotos.pacienteId,
        set: {
          imagen: limpia,
          subidoPor: usuarioId,
          actualizadoAt: new Date(),
        },
      });

    return { tieneFoto: true };
  }

  async quitarFoto(id: string): Promise<{ tieneFoto: false }> {
    const { db, tenantId } = await this.validarPacienteParaFoto(id, true);
    await db
      .delete(schema.pacientesFotos)
      .where(
        and(
          eq(schema.pacientesFotos.pacienteId, id),
          eq(schema.pacientesFotos.tenantId, tenantId),
        ),
      );
    return { tieneFoto: false };
  }

  async obtenerFoto(id: string): Promise<Buffer | null> {
    const { db, tenantId } = await this.validarPacienteParaFoto(id, false);
    const [fila] = await db
      .select({ imagen: schema.pacientesFotos.imagen })
      .from(schema.pacientesFotos)
      .where(
        and(
          eq(schema.pacientesFotos.pacienteId, id),
          eq(schema.pacientesFotos.tenantId, tenantId),
        ),
      )
      .limit(1);
    return fila ? Buffer.from(fila.imagen) : null;
  }

  async obtenerFicha(id: string): Promise<PacienteFichaResponse> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const [row] = await db
      .select({
        id: schema.pacientes.id,
        nombre: schema.pacientes.nombre,
        numeroExpediente: schema.pacientes.numeroExpediente,
        activo: schema.pacientes.activo,
        camposPersonalizados: schema.pacientes.camposPersonalizados,
        carnetToken: schema.pacientes.carnetToken,
        tieneFoto: sql<boolean>`EXISTS (SELECT 1 FROM pacientes_fotos pf
          WHERE pf.tenant_id = ${schema.pacientes.tenantId}
            AND pf.paciente_id = ${schema.pacientes.id})`,
        clienteId: schema.clientes.id,
        clienteNombre: schema.clientes.nombreCompleto,
        clienteTelefono: schema.clientes.telefonoWhatsapp,
      })
      .from(schema.pacientes)
      .innerJoin(
        schema.clientes,
        and(
          eq(schema.pacientes.clienteId, schema.clientes.id),
          eq(schema.pacientes.tenantId, schema.clientes.tenantId),
        ),
      )
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Paciente con ID ${id} no encontrado.`);
    }

    const registrosRows = await db
      .select({
        registro: schema.registrosSalud,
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
          eq(schema.registrosSalud.pacienteId, id),
        ),
      )
      .orderBy(
        desc(schema.registrosSalud.fecha),
        desc(schema.registrosSalud.createdAt),
        asc(schema.registrosSalud.id),
      );

    const campos = (row.camposPersonalizados as Record<string, unknown>) ?? {};

    return {
      paciente: {
        id: row.id,
        nombre: row.nombre,
        numeroExpediente: row.numeroExpediente,
        activo: row.activo,
        tieneEnlaceCarnet: Boolean(row.carnetToken),
        tieneFoto: Boolean(row.tieneFoto),
        especie: extraerCampoTexto(campos, 'especie'),
        raza: extraerCampoTexto(campos, 'raza'),
        alergias: extraerCampoTexto(campos, 'alergias'),
        sexo: extraerCampoTexto(campos, 'sexo'),
        color: extraerCampoTexto(campos, 'color'),
        fecha_nacimiento: extraerCampoTexto(campos, 'fecha_nacimiento'),
        microchip: extraerCampoTexto(campos, 'microchip'),
        habitat: extraerCampoTexto(campos, 'habitat'),
        observaciones: extraerCampoTexto(campos, 'observaciones'),
      },
      cliente: {
        id: row.clienteId,
        nombre: row.clienteNombre ?? null,
        telefono: row.clienteTelefono,
      },
      registros: registrosRows.map(({ registro, empleadoNombre }) =>
        formatearRegistroSalud(registro, empleadoNombre ?? null),
      ),
    };
  }

  async actualizarFicha(
    id: string,
    dto: UpdateFichaPacienteDto,
  ): Promise<PacienteFichaResponse> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const paciente = await this.findOneInternal(id);

    let nombreActualizado: string | undefined;
    if (dto.nombre !== undefined) {
      if (typeof dto.nombre !== 'string') {
        throw new BadRequestException(
          'El nombre de la mascota debe ser un texto válido.',
        );
      }
      const limpio = dto.nombre.trim();
      if (limpio.length === 0) {
        throw new BadRequestException(
          'El nombre de la mascota no puede estar vacío.',
        );
      }
      nombreActualizado = limpio;
    }

    const existentes =
      paciente.camposPersonalizados &&
      typeof paciente.camposPersonalizados === 'object' &&
      !Array.isArray(paciente.camposPersonalizados)
        ? (paciente.camposPersonalizados as Record<string, unknown>)
        : {};
    const fusionados: Record<string, unknown> = { ...existentes };

    const hoyPanama = formatFechaPanama(new Date());

    for (const clave of FICHA_CAMPOS_CLAVES) {
      const valor = dto[clave];
      if (valor === undefined) continue;

      if (valor === null || valor.trim() === '') {
        delete fusionados[clave];
        continue;
      }

      const limpio = valor.trim();
      if (clave === 'fecha_nacimiento') {
        if (
          !esFechaCalendarioValida(limpio) ||
          limpio < FECHA_NACIMIENTO_MINIMA ||
          limpio > hoyPanama
        ) {
          throw new BadRequestException(
            'La fecha de nacimiento debe ser una fecha real YYYY-MM-DD no futura.',
          );
        }
      }

      fusionados[clave] = limpio;
    }

    await db
      .update(schema.pacientes)
      .set({
        ...(nombreActualizado !== undefined && { nombre: nombreActualizado }),
        camposPersonalizados: fusionados,
      })
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      );

    return this.obtenerFicha(id);
  }

  async generarCarnetEnlace(
    id: string,
    regenerar = false,
  ): Promise<{ token: string }> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    const paciente = await this.findOneInternal(id);
    if (!paciente.activo) {
      throw new BadRequestException(
        'No se puede generar un enlace de carnet para una mascota inactiva.',
      );
    }

    if (paciente.carnetToken && !regenerar) {
      return { token: paciente.carnetToken };
    }

    const token = crypto.randomBytes(32).toString('base64url');
    await db
      .update(schema.pacientes)
      .set({ carnetToken: token })
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      );

    return { token };
  }

  async revocarCarnetEnlace(id: string): Promise<{ ok: true }> {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    await validarIndustriaVeterinaria(db, tenantId);

    await this.findOneInternal(id);

    await db
      .update(schema.pacientes)
      .set({ carnetToken: null })
      .where(
        and(
          eq(schema.pacientes.id, id),
          eq(schema.pacientes.tenantId, tenantId),
        ),
      );

    return { ok: true };
  }
}
