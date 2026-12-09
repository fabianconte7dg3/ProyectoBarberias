'use client';

import { Calendar, Clock, User } from 'lucide-react';
import { format, parse } from 'date-fns';
import { es } from 'date-fns/locale';
import { useTenant } from '@/lib/tenant-context';
import { Card } from '@/components/ui/card';
import { IndustryIcon } from '@/components/shared/IndustryIcon';

interface Props {
  servicioNombre: string;
  empleadoNombre: string | null; // null: no se pudo saber, se omite la fila
  fecha: string; // 'yyyy-MM-dd'
  hora: string; // 'HH:mm'
  precio: string;
}

export function BookingSummary({ servicioNombre, empleadoNombre, fecha, hora, precio }: Props) {
  const { terminologiaServicio, terminologiaEmpleado } = useTenant();
  const dateObj = parse(fecha, 'yyyy-MM-dd', new Date());
  const formattedDate = format(dateObj, "EEEE d 'de' MMMM", { locale: es });
  const timeObj = parse(hora, 'HH:mm', new Date());
  const formattedTime = format(timeObj, 'hh:mm a');

  return (
    <Card variant="surface" className="p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Resumen de tu cita</h3>
        <span className="text-base font-bold text-foreground tabular">
          ${Number(precio).toFixed(2)}
        </span>
      </div>

      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <Calendar className="w-4 h-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground first-letter:uppercase">{formattedDate}</p>
            <p className="text-xs text-muted-foreground">Fecha seleccionada</p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Clock className="w-4 h-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground tabular">{formattedTime}</p>
            <p className="text-xs text-muted-foreground">Hora de inicio</p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <IndustryIcon className="w-4 h-4 mt-0.5 text-primary shrink-0" />
          <div className="w-full min-w-0">
            <p className="text-sm font-medium text-foreground truncate">{servicioNombre}</p>
            <p className="text-xs text-muted-foreground">{terminologiaServicio}</p>
          </div>
        </div>

        {empleadoNombre && (
          <div className="flex items-start gap-3">
            <User className="w-4 h-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{empleadoNombre}</p>
              <p className="text-xs text-muted-foreground">{terminologiaEmpleado}</p>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
