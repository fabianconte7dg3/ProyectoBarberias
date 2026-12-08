'use client';

import { Empleado } from '@/lib/types';
import { useTenant } from '@/lib/tenant-context';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { IndustryIcon } from '@/components/shared/IndustryIcon';
import { Check } from 'lucide-react';

interface Props {
  empleado: Empleado;
}

export function BarberProfileCard({ empleado }: Props) {
  const { terminologiaEmpleado } = useTenant();

  return (
    <section aria-labelledby="booking-solo-professional-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="booking-solo-professional-title"
          className="text-base font-semibold tracking-tight text-foreground flex items-center gap-2"
        >
          <IndustryIcon className="size-4 text-primary shrink-0" />
          <span>Tu {terminologiaEmpleado.toLowerCase()} de atención</span>
        </h2>
        <Badge variant="success" dot>
          Asignado
        </Badge>
      </div>

      <Card variant="selected" className="p-4 flex items-center gap-3.5">
        <Avatar
          size="lg"
          selected
          name={empleado.nombre}
          src={empleado.fotoUrl}
        />

        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug break-words">
            {empleado.nombre}
          </h3>
          <p className="text-xs text-muted-foreground">
            {terminologiaEmpleado} · Seleccionado automáticamente
          </p>
        </div>

        <span
          aria-hidden="true"
          className="size-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0"
        >
          <Check className="size-3" strokeWidth={3} />
        </span>
      </Card>
    </section>
  );
}
