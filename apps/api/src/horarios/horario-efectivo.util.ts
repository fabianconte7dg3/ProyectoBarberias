import { and, eq } from 'drizzle-orm';
import * as schema from '../database/schema';
import type { TenantDb } from '../database/tenant/tenant-context';
import {
  formatFechaPanama,
  inicioDiaPanama,
  parseFechaHoraPanama,
  toPanamaShiftedDate,
} from '../common/utils/panama-time.util';

export type DiaSemana = (typeof schema.diaSemanaEnum.enumValues)[number];

const DIAS_SEMANA_PANAMA: readonly DiaSemana[] = [
  'domingo',
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
];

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

export interface AlmuerzoCalculado {
  inicioMinutos: number;
  finMinutos: number;
  strInicio: string;
  strFin: string;
}

export type MotivoFueraHorario =
  'cruza_medianoche' | 'fuera_jornada' | 'almuerzo';

export interface ValidacionHorarioResult {
  valido: boolean;
  motivo?: MotivoFueraHorario;
}

/**
 * Obtiene el día de la semana en hora de Panamá (UTC-5), independiente de la
 * zona horaria del proceso o del día UTC.
 */
export function obtenerDiaSemanaPanama(
  dateOrFechaStr: Date | string,
): DiaSemana {
  const fecha =
    typeof dateOrFechaStr === 'string'
      ? parseFechaHoraPanama(dateOrFechaStr)
      : dateOrFechaStr;
  const shifted = toPanamaShiftedDate(fecha);
  return DIAS_SEMANA_PANAMA[shifted.getUTCDay()];
}

/**
 * Convierte 'HH:mm' o 'HH:mm:ss' a minutos desde medianoche.
 */
export function parseHoraAMinutos(horaStr: string): number {
  const [h = 0, m = 0, s = 0] = horaStr.split(':').map(Number);
  return h * 60 + m + s / 60;
}

function formatMinutosHHMM(mins: number): string {
  const total = Math.floor(mins);
  const hh = Math.floor(total / 60)
    .toString()
    .padStart(2, '0');
  const mm = (total % 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Calcula el máximo retraso acumulado del día (en minutos) comparando
 * `inicioReal - inicioEstimado` en las citas del día.
 */
export function calcularMaxRetrasoMinutos(
  citasDelDia: ReadonlyArray<{
    inicioEstimado: Date | null;
    inicioReal: Date | null;
  }>,
): number {
  let maxRetrasoMinutos = 0;
  for (const c of citasDelDia) {
    if (c.inicioReal && c.inicioEstimado) {
      const diffMs = c.inicioReal.getTime() - c.inicioEstimado.getTime();
      if (diffMs > 0) {
        const diffMins = Math.floor(diffMs / 60000);
        if (diffMins > maxRetrasoMinutos) {
          maxRetrasoMinutos = diffMins;
        }
      }
    }
  }
  return maxRetrasoMinutos;
}

/**
 * Calcula el bloque de almuerzo efectivo desplazado según el retraso acumulado
 * del día y comprimido contra `horaFin`. Compartido entre disponibilidad y
 * validación de reservas para mantener paridad exacta con el calendario.
 */
export function calcularAlmuerzoEfectivo(
  horario: Pick<
    HorarioDiaEfectivo,
    'horaFin' | 'horaAlmuerzoInicio' | 'horaAlmuerzoFin'
  >,
  maxRetrasoMinutos: number,
): AlmuerzoCalculado | null {
  if (!horario.horaAlmuerzoInicio || !horario.horaAlmuerzoFin) {
    return null;
  }

  const almInicioOriginal = parseHoraAMinutos(horario.horaAlmuerzoInicio);
  const almFinOriginal = parseHoraAMinutos(horario.horaAlmuerzoFin);
  const jornadaFinMins = parseHoraAMinutos(horario.horaFin);
  const duracionOriginalMins = almFinOriginal - almInicioOriginal;
  if (duracionOriginalMins <= 0) {
    return null;
  }

  const retraso = Math.max(0, maxRetrasoMinutos);
  const almInicioMins = almInicioOriginal + retraso;
  let almFinMins = almInicioMins + duracionOriginalMins;

  // Regla de compresión contra horaFin
  if (almFinMins > jornadaFinMins) {
    almFinMins = jornadaFinMins;
  }

  if (almInicioMins < jornadaFinMins && almFinMins > almInicioMins) {
    return {
      inicioMinutos: almInicioMins,
      finMinutos: almFinMins,
      strInicio: formatMinutosHHMM(almInicioMins),
      strFin: formatMinutosHHMM(almFinMins),
    };
  }

  return null;
}

/**
 * Valida en hora de Panamá que el rango [inicio, fin) no cruce medianoche,
 * quepa completo en [horaInicio, horaFin] y no se solape con el almuerzo
 * efectivo (desplazado por retraso del día).
 */
export function validarRangoEnHorarioEfectivo(
  inicio: Date,
  fin: Date,
  horario: HorarioDiaEfectivo,
  maxRetrasoMinutos = 0,
): ValidacionHorarioResult {
  if (
    Number.isNaN(inicio.getTime()) ||
    Number.isNaN(fin.getTime()) ||
    fin <= inicio ||
    horario.activo === false
  ) {
    return { valido: false, motivo: 'fuera_jornada' };
  }

  const fechaInicio = formatFechaPanama(inicio);
  if (formatFechaPanama(fin) !== fechaInicio) {
    return { valido: false, motivo: 'cruza_medianoche' };
  }

  const dayStart = inicioDiaPanama(fechaInicio);
  const inicioMins = (inicio.getTime() - dayStart.getTime()) / 60_000;
  const finMins = (fin.getTime() - dayStart.getTime()) / 60_000;

  const jornadaInicioMins = parseHoraAMinutos(horario.horaInicio);
  const jornadaFinMins = parseHoraAMinutos(horario.horaFin);

  if (inicioMins < jornadaInicioMins || finMins > jornadaFinMins) {
    return { valido: false, motivo: 'fuera_jornada' };
  }

  const almuerzo = calcularAlmuerzoEfectivo(horario, maxRetrasoMinutos);
  if (
    almuerzo &&
    inicioMins < almuerzo.finMinutos &&
    finMins > almuerzo.inicioMinutos
  ) {
    return { valido: false, motivo: 'almuerzo' };
  }

  return { valido: true };
}

export function tieneHorarioActivoEfectivo(
  horariosEmpleado: ReadonlyArray<Pick<HorarioDiaEfectivo, 'activo'>>,
  horariosLocal: ReadonlyArray<Pick<HorarioDiaEfectivo, 'activo'>>,
): boolean {
  if (horariosEmpleado.length > 0) {
    return horariosEmpleado.some((h) => h.activo !== false);
  }
  return horariosLocal.some((h) => h.activo !== false);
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
