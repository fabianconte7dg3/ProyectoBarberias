import { ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../database/schema';
import type { TenantDb } from '../database/tenant/tenant-context';
import type { TipoRegistroSalud } from './dto/create-registro-salud.dto';

export interface RegistroSaludItem {
  id: string;
  tipo: TipoRegistroSalud;
  fecha: string;
  nombre: string | null;
  lote: string | null;
  fechaCaducidad: string | null;
  pesoLb: number | null;
  temperaturaC: number | null;
  proximaDosis: string | null;
  notas: string | null;
  externo: boolean;
  empleadoId: string;
  empleadoNombre: string | null;
  avisoEnviadoAt: Date | null;
  anuladoAt: Date | null;
  createdAt: Date;
}

export function formatearRegistroSalud(
  row: typeof schema.registrosSalud.$inferSelect,
  empleadoNombre: string | null,
): RegistroSaludItem {
  return {
    id: row.id,
    tipo: row.tipo as TipoRegistroSalud,
    fecha: row.fecha,
    nombre: row.nombre ?? null,
    lote: row.lote ?? null,
    fechaCaducidad: row.fechaCaducidad ?? null,
    pesoLb: row.pesoLb !== null ? Number(row.pesoLb) : null,
    temperaturaC: row.temperaturaC !== null ? Number(row.temperaturaC) : null,
    proximaDosis: row.proximaDosis ?? null,
    notas: row.notas ?? null,
    externo: row.externo,
    empleadoId: row.empleadoId,
    empleadoNombre,
    avisoEnviadoAt: row.avisoEnviadoAt ?? null,
    anuladoAt: row.anuladoAt ?? null,
    createdAt: row.createdAt,
  };
}

export const FICHA_CAMPOS_CLAVES = [
  'especie',
  'raza',
  'alergias',
  'sexo',
  'color',
  'fecha_nacimiento',
  'microchip',
  'habitat',
  'observaciones',
] as const;

export type FichaCampoClave = (typeof FICHA_CAMPOS_CLAVES)[number];

/**
 * Valida que la cadena tenga formato YYYY-MM-DD y corresponda a una fecha real
 * del calendario (rechaza por ejemplo 2026-02-31 o 2025-02-29).
 */
export function esFechaCalendarioValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

/**
 * Suma `dias` días calendario a una fecha YYYY-MM-DD en aritmética UTC pura.
 */
export function sumarDiasFecha(fechaYYYYMMDD: string, dias: number): string {
  const [y, m, d] = fechaYYYYMMDD.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + dias));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Normaliza el nombre de una vacuna/desparasitación para agrupar dosis previas:
 * minúsculas, sin tildes y espacios colapsados.
 */
export function normalizarNombreSalud(
  nombre: string | null | undefined,
): string {
  return (nombre ?? '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function extraerCampoTexto(
  campos: Record<string, unknown> | null | undefined,
  clave: string,
): string | null {
  if (!campos || typeof campos !== 'object' || Array.isArray(campos)) {
    return null;
  }
  const raw = campos[clave];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function validarIndustriaVeterinaria(
  db: TenantDb,
  tenantId: string,
): Promise<void> {
  const [tenant] = await db
    .select({ industria: schema.barberias.industria })
    .from(schema.barberias)
    .where(eq(schema.barberias.id, tenantId))
    .limit(1);

  if (!tenant || tenant.industria !== 'veterinaria') {
    throw new ForbiddenException(
      'El carnet de salud solo está disponible para negocios veterinarios.',
    );
  }
}
