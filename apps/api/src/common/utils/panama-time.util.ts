export const PANAMA_TIME_ZONE = 'America/Panama';
export const PANAMA_UTC_OFFSET = '-05:00';
export const PANAMA_UTC_OFFSET_MS = 5 * 60 * 60 * 1000;

const MESES_CORTOS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const OFFSET_EXPLICITO_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const SOLO_FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const FECHA_HORA_SIN_OFFSET_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

/**
 * Interpreta una fecha/hora de entrada respetando su offset explícito si lo trae
 * (Z, +HH:MM, -HH:MM), y asumiendo hora de Panamá (-05:00) cuando llega sin offset
 * (ej. "2026-12-07T14:30:00" o "2026-12-07"). Garantiza el mismo instante UTC
 * sin importar la zona horaria del proceso Node (TZ=UTC o TZ=America/Panama).
 */
export function parseFechaHoraPanama(input: string | Date): Date {
  if (input instanceof Date) {
    return new Date(input.getTime());
  }

  const trimmed = typeof input === 'string' ? input.trim() : '';
  if (!trimmed) {
    return new Date(Number.NaN);
  }

  if (SOLO_FECHA_RE.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00.000${PANAMA_UTC_OFFSET}`);
  }

  if (OFFSET_EXPLICITO_RE.test(trimmed)) {
    return new Date(trimmed);
  }

  if (FECHA_HORA_SIN_OFFSET_RE.test(trimmed)) {
    const normalized = trimmed.replace(/^(\d{4}-\d{2}-\d{2})\s+/, '$1T');
    return new Date(`${normalized}${PANAMA_UTC_OFFSET}`);
  }

  return new Date(trimmed);
}

/**
 * Desplaza un instante en -5h para leer los campos de calendario/reloj de Panamá
 * mediante getters UTC (`getUTCFullYear`, `getUTCHours`, etc.), independiente de `TZ`.
 */
export function toPanamaShiftedDate(date: Date = new Date()): Date {
  return new Date(date.getTime() - PANAMA_UTC_OFFSET_MS);
}

export function formatFechaPanama(date: Date = new Date()): string {
  const p = toPanamaShiftedDate(date);
  const y = p.getUTCFullYear();
  const m = String(p.getUTCMonth() + 1).padStart(2, '0');
  const d = String(p.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFechaHoraPanama(date: Date = new Date()): string {
  const p = toPanamaShiftedDate(date);
  const fecha = formatFechaPanama(date);
  const hh = String(p.getUTCHours()).padStart(2, '0');
  const mm = String(p.getUTCMinutes()).padStart(2, '0');
  return `${fecha} ${hh}:${mm}`;
}

export function formatDiaMesCortoPanama(date: Date): string {
  const p = toPanamaShiftedDate(date);
  return `${p.getUTCDate()} ${MESES_CORTOS[p.getUTCMonth()]}`;
}

export function inicioDiaPanama(dateOrStr?: Date | string): Date {
  if (typeof dateOrStr === 'string') {
    const fecha = dateOrStr.trim();
    return new Date(`${fecha}T00:00:00.000${PANAMA_UTC_OFFSET}`);
  }
  const fecha = formatFechaPanama(dateOrStr ?? new Date());
  return new Date(`${fecha}T00:00:00.000${PANAMA_UTC_OFFSET}`);
}

export function finDiaPanama(dateOrStr?: Date | string): Date {
  if (typeof dateOrStr === 'string') {
    const fecha = dateOrStr.trim();
    return new Date(`${fecha}T23:59:59.999${PANAMA_UTC_OFFSET}`);
  }
  const fecha = formatFechaPanama(dateOrStr ?? new Date());
  return new Date(`${fecha}T23:59:59.999${PANAMA_UTC_OFFSET}`);
}

export function rangoDiaPanama(
  fechaStr?: string,
  ahora: Date = new Date(),
): { fechaYYYYMMDD: string; inicioDia: Date; finDia: Date } {
  const fechaYYYYMMDD = fechaStr?.trim() || formatFechaPanama(ahora);
  return {
    fechaYYYYMMDD,
    inicioDia: inicioDiaPanama(fechaYYYYMMDD),
    finDia: finDiaPanama(fechaYYYYMMDD),
  };
}

export function rangoFechasReportePanama(
  desdeStr?: string,
  hastaStr?: string,
  diasAtras = 30,
  ahora: Date = new Date(),
): { desde: Date; hasta: Date } {
  const desde = desdeStr
    ? inicioDiaPanama(desdeStr)
    : inicioDiaPanama(new Date(ahora.getTime() - diasAtras * 86400000));
  const hasta = hastaStr ? finDiaPanama(hastaStr) : finDiaPanama(ahora);
  return { desde, hasta };
}
