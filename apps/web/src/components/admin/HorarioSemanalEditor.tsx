import React from 'react';
import { Switch } from '@/components/ui/switch';

export type DiaSemana =
  | 'lunes'
  | 'martes'
  | 'miercoles'
  | 'jueves'
  | 'viernes'
  | 'sabado'
  | 'domingo';

export const DIAS_SEMANA_CONFIG: { key: DiaSemana; label: string }[] = [
  { key: 'lunes', label: 'Lunes' },
  { key: 'martes', label: 'Martes' },
  { key: 'miercoles', label: 'Miércoles' },
  { key: 'jueves', label: 'Jueves' },
  { key: 'viernes', label: 'Viernes' },
  { key: 'sabado', label: 'Sábado' },
  { key: 'domingo', label: 'Domingo' },
];

export interface DiaState {
  diaSemana: DiaSemana;
  activo: boolean;
  horaInicio: string;
  horaFin: string;
  horaAlmuerzoInicio: string;
  horaAlmuerzoFin: string;
}

export interface HorarioApi {
  diaSemana: string;
  activo: boolean;
  horaInicio?: string | null;
  horaFin?: string | null;
  horaAlmuerzoInicio?: string | null;
  horaAlmuerzoFin?: string | null;
}

export interface DiaHorarioPayload {
  diaSemana: DiaSemana;
  activo?: boolean;
  horaInicio: string;
  horaFin: string;
  horaAlmuerzoInicio?: string;
  horaAlmuerzoFin?: string;
}

export function crearDiasPorDefecto(): Record<DiaSemana, DiaState> {
  return {
    lunes: {
      diaSemana: 'lunes',
      activo: true,
      horaInicio: '09:00',
      horaFin: '19:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    martes: {
      diaSemana: 'martes',
      activo: true,
      horaInicio: '09:00',
      horaFin: '19:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    miercoles: {
      diaSemana: 'miercoles',
      activo: true,
      horaInicio: '09:00',
      horaFin: '19:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    jueves: {
      diaSemana: 'jueves',
      activo: true,
      horaInicio: '09:00',
      horaFin: '19:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    viernes: {
      diaSemana: 'viernes',
      activo: true,
      horaInicio: '09:00',
      horaFin: '19:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    sabado: {
      diaSemana: 'sabado',
      activo: true,
      horaInicio: '09:00',
      horaFin: '18:00',
      horaAlmuerzoInicio: '13:00',
      horaAlmuerzoFin: '14:00',
    },
    domingo: {
      diaSemana: 'domingo',
      activo: false,
      horaInicio: '09:00',
      horaFin: '17:00',
      horaAlmuerzoInicio: '',
      horaAlmuerzoFin: '',
    },
  };
}

/**
 * Normaliza horas con segundos (p. ej. "09:00:00" de Postgres) a "HH:mm".
 */
export function normalizarHoraHHmm(valor?: string | null): string {
  if (!valor) return '';
  const trimmed = valor.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }
  return trimmed;
}

export function aplicarHorariosApi(filas: HorarioApi[]): Record<DiaSemana, DiaState> {
  const next = crearDiasPorDefecto();
  DIAS_SEMANA_CONFIG.forEach((d) => {
    next[d.key] = { ...next[d.key], activo: false };
  });

  filas.forEach((h) => {
    const k = h.diaSemana as DiaSemana;
    if (next[k]) {
      next[k] = {
        diaSemana: k,
        activo: h.activo,
        horaInicio: normalizarHoraHHmm(h.horaInicio) || '09:00',
        horaFin: normalizarHoraHHmm(h.horaFin) || '19:00',
        horaAlmuerzoInicio: normalizarHoraHHmm(h.horaAlmuerzoInicio),
        horaAlmuerzoFin: normalizarHoraHHmm(h.horaAlmuerzoFin),
      };
    }
  });

  return next;
}

export function serializarDiasParaGuardar(
  dias: Record<DiaSemana, DiaState>,
  preservarInactivosSiVacio: boolean,
): DiaHorarioPayload[] {
  const diasActivos: DiaHorarioPayload[] = DIAS_SEMANA_CONFIG.map(({ key }) => dias[key])
    .filter((d) => d.activo)
    .map((d) => {
      const horaAlmuerzoInicio = normalizarHoraHHmm(d.horaAlmuerzoInicio);
      const horaAlmuerzoFin = normalizarHoraHHmm(d.horaAlmuerzoFin);
      return {
        diaSemana: d.diaSemana,
        horaInicio: normalizarHoraHHmm(d.horaInicio),
        horaFin: normalizarHoraHHmm(d.horaFin),
        horaAlmuerzoInicio: horaAlmuerzoInicio || undefined,
        horaAlmuerzoFin: horaAlmuerzoFin || undefined,
      };
    });

  if (diasActivos.length === 0 && preservarInactivosSiVacio) {
    return DIAS_SEMANA_CONFIG.map(({ key }) => {
      const d = dias[key];
      const horaAlmuerzoInicio = normalizarHoraHHmm(d.horaAlmuerzoInicio);
      const horaAlmuerzoFin = normalizarHoraHHmm(d.horaAlmuerzoFin);
      return {
        diaSemana: d.diaSemana,
        activo: false,
        horaInicio: normalizarHoraHHmm(d.horaInicio) || '09:00',
        horaFin: normalizarHoraHHmm(d.horaFin) || '17:00',
        horaAlmuerzoInicio: horaAlmuerzoInicio || undefined,
        horaAlmuerzoFin: horaAlmuerzoFin || undefined,
      };
    });
  }

  return diasActivos;
}

interface HorarioSemanalRowsProps {
  dias: Record<DiaSemana, DiaState>;
  idPrefix: string;
  onToggleDia: (key: DiaSemana) => void;
  onChangeDia: (key: DiaSemana, field: keyof DiaState, val: string) => void;
}

/**
 * Grilla editable de los 7 días de la semana compartida entre Horario del local y HorariosModal.
 */
export function HorarioSemanalRows({
  dias,
  idPrefix,
  onToggleDia,
  onChangeDia,
}: HorarioSemanalRowsProps) {
  return (
    <div className="space-y-2">
      {DIAS_SEMANA_CONFIG.map(({ key, label }) => {
        const d = dias[key];
        return (
          <div
            key={key}
            className={`rounded-xl border p-3 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
              d.activo
                ? 'border-border bg-card'
                : 'border-border/70 bg-surface text-muted-foreground'
            }`}
          >
            <div className="flex items-center justify-between lg:justify-start gap-3 lg:min-w-36">
              <Switch
                id={`${idPrefix}-${key}`}
                checked={d.activo}
                onCheckedChange={() => onToggleDia(key)}
                aria-label={label}
              />
              <label
                htmlFor={`${idPrefix}-${key}`}
                className="text-sm font-medium text-foreground cursor-pointer select-none"
              >
                {label}
              </label>
            </div>

            {d.activo ? (
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:flex items-center gap-1.5 min-w-0">
                  <span className="col-span-3 sm:col-span-1 text-xs text-muted-foreground font-medium">
                    Turno:
                  </span>
                  <input
                    type="time"
                    required
                    aria-label={`Inicio turno ${label}`}
                    value={d.horaInicio}
                    onChange={(e) => onChangeDia(key, 'horaInicio', e.target.value)}
                    className="h-9 w-full sm:w-auto min-w-0 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                  />
                  <span className="text-muted-foreground text-xs text-center">-</span>
                  <input
                    type="time"
                    required
                    aria-label={`Fin turno ${label}`}
                    value={d.horaFin}
                    onChange={(e) => onChangeDia(key, 'horaFin', e.target.value)}
                    className="h-9 w-full sm:w-auto min-w-0 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                  />
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:flex items-center gap-1.5 min-w-0">
                  <span className="col-span-3 sm:col-span-1 text-xs text-muted-foreground font-medium">
                    Almuerzo:
                  </span>
                  <input
                    type="time"
                    aria-label={`Inicio almuerzo ${label}`}
                    value={d.horaAlmuerzoInicio}
                    onChange={(e) => onChangeDia(key, 'horaAlmuerzoInicio', e.target.value)}
                    className="h-9 w-full sm:w-auto min-w-0 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                  />
                  <span className="text-muted-foreground text-xs text-center">-</span>
                  <input
                    type="time"
                    aria-label={`Fin almuerzo ${label}`}
                    value={d.horaAlmuerzoFin}
                    onChange={(e) => onChangeDia(key, 'horaAlmuerzoFin', e.target.value)}
                    className="h-9 w-full sm:w-auto min-w-0 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                  />
                </div>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">No laborable (Cerrado)</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
