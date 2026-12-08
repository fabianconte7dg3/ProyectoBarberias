'use client';

import { Empleado } from '@/lib/types';
import { useTenant } from '@/lib/tenant-context';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { Check, Users } from 'lucide-react';

interface Props {
  empleados: Empleado[];
  selectedId?: string | null; // null significa "Cualquiera"
  onSelect: (id: string | null) => void;
  /** Muestra una indicación clara cuando el paso requiere elegir profesional */
  requiresSelection?: boolean;
  /** Cuando aún no se elige servicio, muestra qué falta */
  lockedHint?: string;
}

export function BarberSelection({
  empleados,
  selectedId,
  onSelect,
  requiresSelection = false,
  lockedHint,
}: Props) {
  const { terminologiaEmpleado } = useTenant();

  return (
    <section aria-labelledby="booking-professional-title" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="booking-professional-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          Elige a tu {terminologiaEmpleado.toLowerCase()}
        </h2>
        {lockedHint ? (
          <span className="text-xs text-muted-foreground">{lockedHint}</span>
        ) : requiresSelection ? (
          <span className="text-xs font-medium text-primary">Elige una opción</span>
        ) : (
          <span className="text-xs text-muted-foreground">Disponible hoy</span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
        {/* Opción especial: Cualquiera */}
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-pressed={selectedId === null}
          className={cn(
            'flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
            selectedId === null
              ? 'border-primary bg-primary-soft ring-1 ring-inset ring-primary'
              : 'border-border bg-card hover:border-border-strong',
          )}
        >
          <Avatar
            size="md"
            selected={selectedId === null}
            fallback={<Users className="size-4" aria-hidden="true" />}
          />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-foreground leading-snug break-words">
              Cualquiera
            </p>
            <p className="text-[11px] text-muted-foreground leading-snug">Primer espacio</p>
          </div>
          {selectedId === null && (
            <span
              aria-hidden="true"
              className="size-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0"
            >
              <Check className="size-2.5" strokeWidth={3} />
            </span>
          )}
        </button>

        {/* Mapeo de profesionales reales */}
        {empleados.map((b) => {
          const isSelected = selectedId === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelect(b.id)}
              aria-pressed={isSelected}
              className={cn(
                'flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                isSelected
                  ? 'border-primary bg-primary-soft ring-1 ring-inset ring-primary'
                  : 'border-border bg-card hover:border-border-strong',
              )}
            >
              <Avatar
                size="md"
                selected={isSelected}
                name={b.nombre}
                src={b.fotoUrl}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-foreground leading-snug break-words">
                  {b.nombre}
                </p>
                <p className="text-[11px] text-muted-foreground leading-snug break-words">
                  {terminologiaEmpleado}
                </p>
              </div>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="size-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0"
                >
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
