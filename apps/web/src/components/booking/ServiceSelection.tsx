'use client';

import { Servicio, ComboPublico } from '@/lib/types';
import { useTenant } from '@/lib/tenant-context';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { IndustryIcon } from '@/components/booking/IndustryIcon';
import { cn } from '@/lib/utils';
import { Check, Layers } from 'lucide-react';

interface Props {
  servicios: Servicio[];
  combos?: ComboPublico[];
  selectedServicioId?: string;
  selectedComboId?: string;
  onSelectServicio: (id: string) => void;
  onSelectCombo: (id: string) => void;
}

export function ServiceSelection({
  servicios,
  combos = [],
  selectedServicioId,
  selectedComboId,
  onSelectServicio,
  onSelectCombo,
}: Props) {
  const { terminologiaServicio } = useTenant();
  const totalOpciones = servicios.length + combos.length;

  return (
    <section aria-labelledby="booking-services-title" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="booking-services-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          Elige tu {terminologiaServicio.toLowerCase()}
        </h2>
        {totalOpciones > 0 && (
          <span className="text-xs text-muted-foreground tabular">
            {totalOpciones} {totalOpciones === 1 ? 'disponible' : 'disponibles'}
          </span>
        )}
      </div>

      {totalOpciones === 0 ? (
        <EmptyState
          icon={<IndustryIcon className="size-6" />}
          title={`Sin opciones disponibles`}
          description={`Este negocio aún no tiene ${terminologiaServicio.toLowerCase()}s habilitados para reserva en línea.`}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {servicios.map((s) => {
            const isSelected = selectedServicioId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectServicio(s.id)}
                aria-pressed={isSelected}
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                  isSelected
                    ? 'border-primary bg-primary-soft ring-1 ring-inset ring-primary'
                    : 'border-border bg-card hover:border-border-strong',
                )}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{s.nombre}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 tabular">
                    {s.duracionMinutos} min
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold text-foreground tabular">
                    ${Number(s.precioBase).toFixed(2)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-[18px] rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border-strong bg-background',
                    )}
                  >
                    {isSelected && <Check className="size-3" strokeWidth={2.75} />}
                  </span>
                </div>
              </button>
            );
          })}

          {combos.map((c) => {
            const isSelected = selectedComboId === c.id;
            const duracion =
              c.duracionAjustadaMinutos ||
              c.servicios.reduce((t, cs) => t + cs.servicio.duracionMinutos, 0);

            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCombo(c.id)}
                aria-pressed={isSelected}
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                  isSelected
                    ? 'border-primary bg-primary-soft ring-1 ring-inset ring-primary'
                    : 'border-border bg-card hover:border-border-strong',
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{c.nombre}</p>
                    <Badge variant="neutral" className="px-1.5 py-0 text-[10px] shrink-0">
                      <Layers className="size-2.5" aria-hidden="true" />
                      Combo
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {duracion} min · {c.servicios.map((cs) => cs.servicio.nombre).join(' + ')}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold text-foreground tabular">
                    ${Number(c.precioTotal).toFixed(2)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-[18px] rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border-strong bg-background',
                    )}
                  >
                    {isSelected && <Check className="size-3" strokeWidth={2.75} />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
