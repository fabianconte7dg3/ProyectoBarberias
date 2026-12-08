import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export interface Ocupado {
  tipo: 'cita' | 'bloqueo';
  id: string;
  inicio: string;
  fin: string;
}

export interface Jornada {
  inicio: string; // "HH:mm:ss"
  fin: string;
}

export interface AlmuerzoCalculado {
  inicioMinutos: number;
  finMinutos: number;
}

export interface DisponibilidadDia {
  disponible: boolean;
  jornada: Jornada | null;
  ocupados: Ocupado[];
  almuerzo: AlmuerzoCalculado | null;
}

export const PANAMA_TIME_ZONE = 'America/Panama';
const INTERVALO_SLOT_MINUTOS = 30;
const OFFSET_EXPLICITO_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const FECHA_HORA_SIN_OFFSET_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

function minutosDesdeMedianoche(horaStr: string): number {
  const [h, m] = horaStr.split(':').map(Number);
  return h * 60 + m;
}

function parseIsoEnPanama(iso: string): Date {
  const trimmed = iso.trim();
  if (!trimmed) return new Date(Number.NaN);
  if (OFFSET_EXPLICITO_RE.test(trimmed)) {
    return new Date(trimmed);
  }
  if (FECHA_HORA_SIN_OFFSET_RE.test(trimmed)) {
    return fromZonedTime(trimmed.replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 '), PANAMA_TIME_ZONE);
  }
  return new Date(trimmed);
}

function obtenerRangoOcupadoEnDia(
  inicioIso: string,
  finIso: string,
  dayStart: Date,
  dayEnd: Date,
): { inicio: number; fin: number } | null {
  const start = parseIsoEnPanama(inicioIso);
  const end = parseIsoEnPanama(finIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end <= dayStart || start >= dayEnd) return null;

  const inicio =
    start <= dayStart ? 0 : Math.floor((start.getTime() - dayStart.getTime()) / 60_000);
  const fin =
    end >= dayEnd ? 24 * 60 : Math.ceil((end.getTime() - dayStart.getTime()) / 60_000);

  return fin > inicio ? { inicio, fin } : null;
}

function seSolapan(inicioA: number, finA: number, inicioB: number, finB: number): boolean {
  return inicioA < finB && finA > inicioB;
}

/**
 * Traduce la disponibilidad cruda de GET /horarios/disponibilidad en una lista
 * de horarios "HH:mm" seleccionables en hora de Panamá (America/Panama), dado
 * cuánto dura el servicio/combo elegido. Compartida entre el caso de un
 * empleado específico y el caso "Cualquiera" (unión de varios empleados).
 */
export function calcularSlotsDisponibles(selectedDate: string, duracionMinutos: number, disp: DisponibilidadDia): string[] {
  if (!disp.disponible || !disp.jornada) return [];

  const now = new Date();
  const dayStart = fromZonedTime(`${selectedDate} 00:00:00`, PANAMA_TIME_ZONE);
  if (Number.isNaN(dayStart.getTime())) return [];
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const todayPanama = formatInTimeZone(now, PANAMA_TIME_ZONE, 'yyyy-MM-dd');
  if (selectedDate < todayPanama) return [];
  const isTodaySelection = selectedDate === todayPanama;

  const inicioJornada = minutosDesdeMedianoche(disp.jornada.inicio);
  const finJornada = minutosDesdeMedianoche(disp.jornada.fin);

  const rangosOcupados = disp.ocupados
    .map((o) => obtenerRangoOcupadoEnDia(o.inicio, o.fin, dayStart, dayEnd))
    .filter((r): r is { inicio: number; fin: number } => r !== null);

  const slots: string[] = [];
  for (let inicio = inicioJornada; inicio + duracionMinutos <= finJornada; inicio += INTERVALO_SLOT_MINUTOS) {
    const fin = inicio + duracionMinutos;
    const hhmm = `${String(Math.floor(inicio / 60)).padStart(2, '0')}:${String(inicio % 60).padStart(2, '0')}`;

    if (isTodaySelection) {
      const slotInstant = new Date(dayStart.getTime() + inicio * 60_000);
      if (slotInstant.getTime() < now.getTime()) continue;
    }

    if (disp.almuerzo && seSolapan(inicio, fin, disp.almuerzo.inicioMinutos, disp.almuerzo.finMinutos)) continue;

    const ocupado = rangosOcupados.some((r) => seSolapan(inicio, fin, r.inicio, r.fin));
    if (ocupado) continue;

    slots.push(hhmm);
  }

  return slots;
}
