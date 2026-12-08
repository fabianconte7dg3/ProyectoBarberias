import { and, eq } from 'drizzle-orm';
import * as schema from '../database/schema';
import type { TenantDb } from '../database/tenant/tenant-context';

export type DiaSemana = (typeof schema.diaSemanaEnum.enumValues)[number];

export interface HorarioDiaEfectivo {
  diaSemana: DiaSemana;
  horaInicio: string;
  horaFin: string;
  horaAlmuerzoInicio: string | null;
  horaAlmuerzoFin: string | null;
  activo?: boolean;
}

export interface ResultadoHorarioEfectivo {
  fuente: 'empleado' | 'local' | 'ninguno';
  horario: HorarioDiaEfectivo | null;
}

/**
 * Regla única de herencia de horarios:
 * - Si el empleado tiene al menos una fila propia en `horarios`, manda la suya
 *   (aunque ese día esté inactivo o ausente).
 * - Si el empleado no tiene ninguna fila en `horarios`, hereda el horario del local.
 * - Si el negocio tampoco configuró horario del local, no hay horario activo.
 */
export function resolverHorarioEfectivoDia(
  horariosEmpleado: readonly HorarioDiaEfectivo[],
  horariosLocal: readonly HorarioDiaEfectivo[],
  diaSemana: DiaSemana,
): ResultadoHorarioEfectivo {
  if (horariosEmpleado.length > 0) {
    const propio = horariosEmpleado.find((h) => h.diaSemana === diaSemana);
    if (!propio || propio.activo === false) {
      return { fuente: 'empleado', horario: null };
    }
    return { fuente: 'empleado', horario: propio };
  }

  if (horariosLocal.length === 0) {
    return { fuente: 'ninguno', horario: null };
  }

  const local = horariosLocal.find((h) => h.diaSemana === diaSemana);
  if (!local || local.activo === false) {
    return { fuente: 'local', horario: null };
  }
  return { fuente: 'local', horario: local };
}

/**
 * Consulta las tablas de horarios dentro del scope del tenant y resuelve el
 * horario efectivo del día usando `resolverHorarioEfectivoDia`.
 */
export async function obtenerHorarioEfectivoDia(
  db: TenantDb,
  tenantId: string,
  empleadoId: string,
  diaSemana: DiaSemana,
): Promise<ResultadoHorarioEfectivo> {
  const horariosEmpleado = await db.query.horarios.findMany({
    where: and(
      eq(schema.horarios.tenantId, tenantId),
      eq(schema.horarios.empleadoId, empleadoId),
    ),
  });

  if (horariosEmpleado.length > 0) {
    return resolverHorarioEfectivoDia(horariosEmpleado, [], diaSemana);
  }

  const horariosLocal = db.query.horariosLocal
    ? await db.query.horariosLocal.findMany({
        where: eq(schema.horariosLocal.tenantId, tenantId),
      })
    : [];

  return resolverHorarioEfectivoDia(horariosEmpleado, horariosLocal, diaSemana);
}
