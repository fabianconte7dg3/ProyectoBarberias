export type TipoRegistroSalud = 'vacuna' | 'desparasitacion' | 'control';

export interface PacienteBusquedaItem {
  id: string;
  nombre: string;
  especie: string | null;
  raza: string | null;
  clienteId: string;
  clienteNombre: string | null;
  clienteTelefono: string;
  ultimaVisita: string | null;
  tieneFoto?: boolean;
}

export interface PacienteBusquedaResponse {
  total: number;
  items: PacienteBusquedaItem[];
}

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
  avisoEnviadoAt: string | null;
  anuladoAt: string | null;
  createdAt: string;
}

export interface PacienteFichaData {
  id: string;
  nombre: string;
  activo: boolean;
  tieneEnlaceCarnet: boolean;
  tieneFoto?: boolean;
  especie: string | null;
  raza: string | null;
  alergias: string | null;
  sexo: string | null;
  color: string | null;
  fecha_nacimiento: string | null;
  microchip: string | null;
  habitat: string | null;
  observaciones: string | null;
}

export interface PacienteFichaResponse {
  paciente: PacienteFichaData;
  cliente: {
    id: string;
    nombre: string | null;
    telefono: string;
  };
  registros: RegistroSaludItem[];
}

export interface ProximaDosisItem {
  registroId: string;
  pacienteId: string;
  pacienteNombre: string;
  especie: string | null;
  clienteNombre: string | null;
  clienteTelefono: string;
  tipo: TipoRegistroSalud;
  nombre: string | null;
  fecha: string;
  proximaDosis: string;
  vencida: boolean;
  avisoEnviadoAt: string | null;
}

export interface CarnetPublicoRegistro {
  tipo: TipoRegistroSalud;
  fecha: string;
  nombre: string | null;
  lote: string | null;
  pesoLb: number | null;
  temperaturaC: number | null;
  proximaDosis: string | null;
  externo: boolean;
  profesional: string | null;
}

export interface CarnetPublicoResponse {
  negocio: {
    nombre: string;
    telefono: string | null;
  };
  mascota: {
    nombre: string;
    especie: string | null;
    raza: string | null;
    sexo: string | null;
    color: string | null;
    fechaNacimiento: string | null;
    microchip: string | null;
    tieneFoto?: boolean;
  };
  registros: CarnetPublicoRegistro[];
}

export const VACUNAS_COMUNES = [
  'Rabia',
  'Quíntuple',
  'Séxtuple',
  'Bordetella',
  'Giardia',
  'Triple felina',
  'Leucemia felina',
] as const;

export const DESPARASITACIONES_COMUNES = [
  'Fenbendazol',
  'NexGard Spectra',
  'Heartgard',
  'Frontline',
] as const;

export const LB_A_KG = 0.45359237;

export function lbAKg(lb: number): number {
  return Math.round(lb * LB_A_KG * 10) / 10;
}

export function formatNumeroLimpio(valor: number, decimales = 1): string {
  const redondeado = Number(valor.toFixed(decimales));
  return Number.isInteger(redondeado) ? String(redondeado) : redondeado.toFixed(decimales);
}

export function formatPesoLbYKg(lb: number): string {
  return `${Number(lb.toFixed(2))} lb (${formatNumeroLimpio(lbAKg(lb), 1)} kg)`;
}

export function hoyPanamaYYYYMMDD(ahora: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Panama',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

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

function parseUTCDate(fechaYYYYMMDD: string): Date | null {
  if (!esFechaCalendarioValida(fechaYYYYMMDD)) return null;
  const [y, m, d] = fechaYYYYMMDD.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatFechaCorta(fechaYYYYMMDD: string | null | undefined): string {
  if (!fechaYYYYMMDD) return '—';
  const dt = parseUTCDate(fechaYYYYMMDD);
  if (!dt) return fechaYYYYMMDD;
  return dt.toLocaleDateString('es-PA', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatFechaLarga(fechaYYYYMMDD: string | null | undefined): string {
  if (!fechaYYYYMMDD) return '—';
  const dt = parseUTCDate(fechaYYYYMMDD);
  if (!dt) return fechaYYYYMMDD;
  return dt.toLocaleDateString('es-PA', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatFechaHoraCorta(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('es-PA', {
    timeZone: 'America/Panama',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function sumarDiasFecha(fechaYYYYMMDD: string, dias: number): string {
  const base = esFechaCalendarioValida(fechaYYYYMMDD) ? fechaYYYYMMDD : hoyPanamaYYYYMMDD();
  const [y, m, d] = base.split('-').map(Number);
  return formatUTCDateYYYYMMDD(new Date(Date.UTC(y, m - 1, d + dias)));
}

export type AtajoProximaDosis = '3w' | '1m' | '3m' | '1y';

/**
 * Calcula una fecha futura a partir de `fechaBase` (`YYYY-MM-DD`) en aritmética
 * calendario UTC pura, ajustando al último día del mes cuando corresponde.
 */
export function sumarAtajoProximaDosis(
  fechaBase: string,
  atajo: AtajoProximaDosis,
): string {
  const base = esFechaCalendarioValida(fechaBase) ? fechaBase : hoyPanamaYYYYMMDD();
  const [y, m, d] = base.split('-').map(Number);

  if (atajo === '3w') {
    const dt = new Date(Date.UTC(y, m - 1, d + 21));
    return formatUTCDateYYYYMMDD(dt);
  }

  const addMonths = atajo === '1m' ? 1 : atajo === '3m' ? 3 : 12;
  const totalMonths = y * 12 + (m - 1) + addMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = totalMonths % 12;
  const ultimoDiaDelMes = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, ultimoDiaDelMes);
  return formatUTCDateYYYYMMDD(new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay)));
}

function formatUTCDateYYYYMMDD(dt: Date): string {
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function calcularEdadMascota(
  fechaNacimiento: string | null | undefined,
  hoy: string = hoyPanamaYYYYMMDD(),
): string | null {
  if (!fechaNacimiento || !esFechaCalendarioValida(fechaNacimiento) || !esFechaCalendarioValida(hoy)) {
    return null;
  }
  if (fechaNacimiento > hoy) return null;

  const [ny, nm, nd] = fechaNacimiento.split('-').map(Number);
  const [hy, hm, hd] = hoy.split('-').map(Number);

  let anos = hy - ny;
  let meses = hm - nm;
  if (hd < nd) {
    meses -= 1;
  }
  if (meses < 0) {
    anos -= 1;
    meses += 12;
  }

  if (anos >= 2) {
    return `${anos} años`;
  }
  if (anos === 1) {
    return meses > 0
      ? `1 año y ${meses} ${meses === 1 ? 'mes' : 'meses'}`
      : '1 año';
  }
  if (meses >= 1) {
    return `${meses} ${meses === 1 ? 'mes' : 'meses'}`;
  }

  const nacMs = Date.UTC(ny, nm - 1, nd);
  const hoyMs = Date.UTC(hy, hm - 1, hd);
  const dias = Math.max(0, Math.round((hoyMs - nacMs) / 86_400_000));
  if (dias === 0) return 'Recién nacida';
  return `${dias} ${dias === 1 ? 'día' : 'días'}`;
}

export function normalizarNombreSalud(nombre: string | null | undefined): string {
  return (nombre ?? '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function combinarSugerenciasNombre(
  usados: Array<string | null | undefined>,
  comunes: readonly string[],
): string[] {
  const vistos = new Set<string>();
  const resultado: string[] = [];

  for (const item of [...usados, ...comunes]) {
    const limpio = item?.trim();
    if (!limpio) continue;
    const clave = normalizarNombreSalud(limpio);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    resultado.push(limpio);
  }

  return resultado;
}

export function normalizarTelefonoWhatsApp(telefono: string | null | undefined): string | null {
  if (!telefono) return null;
  const digitos = telefono.replace(/\D/g, '').replace(/^00/, '');
  if (digitos.length < 7) return null;
  if (digitos.length === 8 || digitos.length === 7) {
    return `507${digitos}`;
  }
  return digitos;
}

export function construirUrlWhatsApp(
  telefono: string | null | undefined,
  mensaje?: string,
): string | null {
  const normalizado = normalizarTelefonoWhatsApp(telefono);
  if (!normalizado) return null;
  if (!mensaje) return `https://wa.me/${normalizado}`;
  return `https://wa.me/${normalizado}?text=${encodeURIComponent(mensaje)}`;
}

export function construirMensajeProximaDosis(params: {
  clienteNombre: string | null | undefined;
  nombreNegocio: string;
  pacienteNombre: string;
  tipo: TipoRegistroSalud;
  nombreRegistro: string | null | undefined;
  proximaDosis: string;
  vencida: boolean;
  urlReserva: string;
}): string {
  const dueno = params.clienteNombre?.trim() || 'estimado cliente';
  const verbo = params.vencida ? 'tocaba' : 'toca';
  const nombreItem = params.nombreRegistro?.trim();
  const tratamiento =
    params.tipo === 'vacuna'
      ? nombreItem
        ? `la vacuna ${nombreItem}`
        : 'su vacuna'
      : params.tipo === 'desparasitacion'
        ? nombreItem
          ? `la desparasitación ${nombreItem}`
          : 'su desparasitación'
        : nombreItem
          ? `el control ${nombreItem}`
          : 'su control';
  const fechaFormateada = formatFechaLarga(params.proximaDosis);

  return `Hola ${dueno}, le escribimos de ${params.nombreNegocio}. A ${params.pacienteNombre} le ${verbo} ${tratamiento} el ${fechaFormateada}. Puede reservar aquí: ${params.urlReserva}`;
}

export function formatSexoLabel(sexo: string | null | undefined): string | null {
  if (sexo === 'macho') return 'Macho';
  if (sexo === 'hembra') return 'Hembra';
  return null;
}

export function formatHabitatLabel(habitat: string | null | undefined): string | null {
  if (habitat === 'adentro') return 'Adentro';
  if (habitat === 'afuera') return 'Afuera';
  if (habitat === 'ambos') return 'Adentro y afuera';
  return null;
}

/**
 * Extrae las próximas dosis vigentes desde los registros públicos (ya ordenados
 * de más reciente a más antiguo), aplicando la misma regla de agrupación del
 * backend: solo cuenta el registro más reciente por (tipo, nombre normalizado).
 */
export function extraerProximasDosisPublico(
  registros: CarnetPublicoRegistro[],
  hoy: string = hoyPanamaYYYYMMDD(),
): Array<CarnetPublicoRegistro & { vencida: boolean }> {
  const vistos = new Set<string>();
  const resultado: Array<CarnetPublicoRegistro & { vencida: boolean }> = [];

  for (const r of registros) {
    const clave = `${r.tipo}|${normalizarNombreSalud(r.nombre)}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);

    if (r.proximaDosis) {
      resultado.push({
        ...r,
        vencida: r.proximaDosis < hoy,
      });
    }
  }

  resultado.sort((a, b) => (a.proximaDosis ?? '').localeCompare(b.proximaDosis ?? ''));
  return resultado;
}

export interface DosisPendienteFichaItem {
  registroId: string;
  tipo: TipoRegistroSalud;
  nombre: string | null;
  fecha: string;
  proximaDosis: string;
  vencida: boolean;
}

/**
 * Extrae las dosis vencidas o dentro de los próximos `dias` días para la ficha
 * de una mascota, aplicando la misma regla del backend: solo cuenta el registro
 * no anulado más reciente de cada grupo (tipo, nombre normalizado).
 */
export function extraerDosisPendientesFicha(
  registros: RegistroSaludItem[],
  dias = 30,
  hoy: string = hoyPanamaYYYYMMDD(),
): DosisPendienteFichaItem[] {
  const ordenados = [...registros]
    .filter((r) => !r.anuladoAt)
    .sort((a, b) => {
      const cmpFecha = b.fecha.localeCompare(a.fecha);
      if (cmpFecha !== 0) return cmpFecha;
      const cmpCreated = b.createdAt.localeCompare(a.createdAt);
      if (cmpCreated !== 0) return cmpCreated;
      return a.id.localeCompare(b.id);
    });

  const fechaLimite = sumarDiasFecha(hoy, dias);
  const vistos = new Set<string>();
  const resultado: DosisPendienteFichaItem[] = [];

  for (const r of ordenados) {
    const clave = `${r.tipo}|${normalizarNombreSalud(r.nombre)}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);

    if (r.proximaDosis && r.proximaDosis <= fechaLimite) {
      resultado.push({
        registroId: r.id,
        tipo: r.tipo,
        nombre: r.nombre ?? null,
        fecha: r.fecha,
        proximaDosis: r.proximaDosis,
        vencida: r.proximaDosis < hoy,
      });
    }
  }

  resultado.sort((a, b) => {
    const cmp = a.proximaDosis.localeCompare(b.proximaDosis);
    if (cmp !== 0) return cmp;
    return a.registroId.localeCompare(b.registroId);
  });

  return resultado;
}
