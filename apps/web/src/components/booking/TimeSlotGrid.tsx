'use client';

import { parse, format, addMinutes } from 'date-fns';
import { Check, Clock, Sunrise, Sun, Moon } from 'lucide-react';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface Props {
  slots: string[]; // "HH:mm", ya calculados (ver lib/disponibilidad.ts)
  selectedTime?: string;
  onSelect: (time: string) => void;
  duracionMinutos: number;
  loading?: boolean;
  mensajeVacio?: string;
}

const GRUPOS: Array<{ label: string; icon: typeof Sunrise; enRango: (hora: number) => boolean }> = [
  { label: 'Mañana', icon: Sunrise, enRango: (h) => h < 12 },
  { label: 'Tarde', icon: Sun, enRango: (h) => h >= 12 && h < 19 },
  { label: 'Noche', icon: Moon, enRango: (h) => h >= 19 },
];

export function TimeSlotGrid({
  slots,
  selectedTime,
  onSelect,
  duracionMinutos,
  loading,
  mensajeVacio = 'No hay espacios libres para este día. Prueba seleccionando otra fecha.',
}: Props) {
  if (loading) {
    return (
      <section aria-label="Cargando horarios" className="space-y-3">
        <div className="flex items-baseline justify-between">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      </section>
    );
  }

  if (slots.length === 0) {
    return (
      <EmptyState
        icon={<Clock className="size-6" />}
        title="Sin horarios disponibles"
        description={mensajeVacio}
      />
    );
  }

  const gruposConSlots = GRUPOS.map((grupo) => ({
    ...grupo,
    slots: slots.filter((time) => grupo.enRango(parse(time, 'HH:mm', new Date()).getHours())),
  })).filter((g) => g.slots.length > 0);

  return (
    <section aria-labelledby="booking-time-title" className="space-y-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="booking-time-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          ¿A qué hora?
        </h2>
        <span className="text-xs text-muted-foreground tabular">
          {slots.length} {slots.length === 1 ? 'horario' : 'horarios'}
        </span>
      </div>

      {gruposConSlots.map((grupo) => {
        const Icon = grupo.icon;
        return (
          <div key={grupo.label} className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Icon className="size-3.5 text-primary" aria-hidden="true" />
              <span>{grupo.label}</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {grupo.slots.map((time) => {
                const isSelected = selectedTime === time;
                const startTimeObj = parse(time, 'HH:mm', new Date());
                const endTimeObj = addMinutes(startTimeObj, duracionMinutos);
                const endTime = format(endTimeObj, 'hh:mm a');
                const displayStart = format(startTimeObj, 'hh:mm a');

                return (
                  <button
                    key={time}
                    type="button"
                    onClick={() => onSelect(time)}
                    aria-pressed={isSelected}
                    className={cn(
                      'relative flex flex-col items-center justify-center py-3.5 px-3 rounded-xl border transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                      isSelected
                        ? 'border-primary bg-primary-soft ring-1 ring-inset ring-primary'
                        : 'border-border bg-card hover:border-border-strong',
                    )}
                  >
                    <span
                      className={cn(
                        'text-sm sm:text-base font-semibold tabular',
                        isSelected ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {displayStart}
                    </span>
                    <span className="text-xs text-muted-foreground mt-0.5 tabular">
                      hasta {endTime}
                    </span>

                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-2 size-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center"
                      >
                        <Check className="size-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
