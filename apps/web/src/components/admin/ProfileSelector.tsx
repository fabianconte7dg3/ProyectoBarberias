'use client';

import React from 'react';
import { useTenant } from '@/lib/tenant-context';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface StaffMember {
  id: string;
  nombreCompleto: string;
  rol: 'admin' | 'empleado' | 'recepcion';
}

interface ProfileSelectorProps {
  staff: StaffMember[];
  onSelect: (user: StaffMember) => void;
}

export function ProfileSelector({ staff, onSelect }: ProfileSelectorProps) {
  const tenant = useTenant();

  // 'admin'/'recepcion' son roles de plataforma, no del vertical de negocio — no tienen
  // terminología dinámica propia (a diferencia de 'empleado', ver terminologiaEmpleado).
  function etiquetaRol(rol: StaffMember['rol']): string {
    if (rol === 'empleado') return tenant.terminologiaEmpleado;
    if (rol === 'recepcion') return 'Recepción';
    return 'Administrador';
  }

  const gridClass =
    staff.length === 1
      ? 'grid-cols-1 max-w-xs mx-auto'
      : staff.length === 2
        ? 'grid-cols-1 sm:grid-cols-2 max-w-md mx-auto'
        : 'grid-cols-2 sm:grid-cols-3';

  return (
    <div className="w-full max-w-xl mx-auto space-y-6">
      <div className="text-center space-y-1.5">
        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
          ¿Quién está ingresando?
        </h2>
        <p className="text-sm text-muted-foreground">
          Selecciona tu usuario de turno para ingresar con tu PIN de 4 dígitos
        </p>
      </div>

      <div className={cn('grid gap-3 sm:gap-4 w-full', gridClass)}>
        {staff.map((member) => (
          <button
            key={member.id}
            type="button"
            onClick={() => onSelect(member)}
            className="group flex flex-col items-center justify-center min-h-[144px] p-5 rounded-xl border border-border bg-card hover:border-primary hover:bg-primary-soft/60 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
          >
            <Avatar
              name={member.nombreCompleto}
              size="lg"
              className="mb-3 size-14 text-base border-border bg-surface text-foreground group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors"
            />
            <span className="font-semibold text-base text-foreground group-hover:text-primary text-center line-clamp-1">
              {member.nombreCompleto}
            </span>
            <Badge variant="neutral" className="mt-2">
              {etiquetaRol(member.rol)}
            </Badge>
          </button>
        ))}
      </div>
    </div>
  );
}
