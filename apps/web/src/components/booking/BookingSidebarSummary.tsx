'use client';

import { Calendar, Clock, User } from 'lucide-react';
import { format, parse } from 'date-fns';
import { es } from 'date-fns/locale';
import { useTenant } from '@/lib/tenant-context';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { IndustryIcon } from '@/components/booking/IndustryIcon';

interface Props {
  servicioNombre?: string;
  duracionMinutos?: number;
  precio?: string;
  /** undefined = aún no elegido, null = "Cualquiera", string = nombre elegido */
  empleadoNombre?: string | null;
  fecha?: string; // 'yyyy-MM-dd'
  hora?: string; // 'HH:mm'
  /** Acción principal opcional para escritorio */
  actionLabel?: string;
  actionDisabled?: boolean;
  actionLoading?: boolean;
  actionHint?: string;
  onAction?: () => void;
}

export function BookingSidebarSummary({
  servicioNombre,
  duracionMinutos,
  precio,
  empleadoNombre,
  fecha,
  hora,
  actionLabel,
  actionDisabled = false,
  actionLoading = false,
  actionHint,
  onAction,
}: Props) {
  const { terminologiaServicio, terminologiaEmpleado } = useTenant();

  let fechaHoraTexto: string | null = null;
  if (fecha && hora) {
    const dateObj = parse(fecha, 'yyyy-MM-dd', new Date());
    const timeObj = parse(hora, 'HH:mm', new Date());
    fechaHoraTexto = `${format(dateObj, "EEEE d 'de' MMMM", { locale: es })} · ${format(timeObj, 'hh:mm a')}`;
  }

  return (
    <Card className="p-5 space-y-4">
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Resumen de tu cita</h3>
      </div>

      <div className="space-y-3">
        {/* Servicio o Combo */}
        {servicioNombre ? (
          <div className="flex items-start gap-3 p-3 bg-surface border border-border rounded-xl">
            <IndustryIcon className="w-4 h-4 mt-0.5 text-primary shrink-0" />
            <div className="w-full min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">{servicioNombre}</p>
              <p className="text-xs text-muted-foreground mt-0.5 tabular">
                {duracionMinutos ? `${duracionMinutos} minutos` : terminologiaServicio}
              </p>
              {precio && (
                <p className="text-sm font-semibold text-foreground tabular mt-1">
                  ${Number(precio).toFixed(2)}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 border border-dashed border-border rounded-xl">
            <p className="text-xs text-muted-foreground">
              Elige tu {terminologiaServicio.toLowerCase()}...
            </p>
          </div>
        )}

        {/* Profesional */}
        {empleadoNombre !== undefined ? (
          <div className="flex items-start gap-3 px-1">
            <User className="w-4 h-4 mt-0.5 text-outline shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">
                {empleadoNombre || `Cualquier ${terminologiaEmpleado.toLowerCase()} disponible`}
              </p>
              <p className="text-xs text-muted-foreground">{terminologiaEmpleado}</p>
            </div>
          </div>
        ) : (
          <div className="p-3 border border-dashed border-border rounded-xl">
            <p className="text-xs text-muted-foreground">
              Elige tu {terminologiaEmpleado.toLowerCase()}...
            </p>
          </div>
        )}

        {/* Fecha y Hora */}
        {fechaHoraTexto ? (
          <div className="flex items-start gap-3 px-1">
            <Calendar className="w-4 h-4 mt-0.5 text-outline shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground capitalize">{fechaHoraTexto}</p>
              <p className="text-xs text-muted-foreground">Fecha y hora de tu cita</p>
            </div>
          </div>
        ) : (
          <div className="p-3 border border-dashed border-border rounded-xl flex items-start gap-2.5">
            <Clock className="w-4 h-4 mt-0.5 text-outline shrink-0" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">Aún no seleccionas día y hora...</p>
          </div>
        )}
      </div>

      {/* Total */}
      <div className="pt-3 border-t border-border flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">Total</span>
        <span className="text-lg font-bold text-foreground tabular">
          {precio ? `$${Number(precio).toFixed(2)}` : '—'}
        </span>
      </div>

      {/* Acción principal opcional en escritorio */}
      {onAction && actionLabel && (
        <div className="space-y-2 pt-1">
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={actionDisabled}
            loading={actionLoading}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
          {actionDisabled && actionHint && (
            <p className="text-xs text-muted-foreground text-center">{actionHint}</p>
          )}
        </div>
      )}
    </Card>
  );
}
