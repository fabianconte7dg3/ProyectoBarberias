'use client';

import React from 'react';
import { Calendar, Clock } from 'lucide-react';
import { CitaAgenda, CitaCard } from './CitaCard';
import { useTenant } from '@/lib/tenant-context';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';

interface ListaTurnosViewProps {
  citas: CitaAgenda[];
  currentUserId: string;
  currentUserRole: string;
  onStatusChange: (citaId: string, nuevoEstado: CitaAgenda['estado']) => void;
  onCobrarClick?: (cita: CitaAgenda) => void;
  onConsultaClick?: (cita: CitaAgenda) => void;
}

export function ListaTurnosView({
  citas,
  currentUserId,
  currentUserRole,
  onStatusChange,
  onCobrarClick,
  onConsultaClick,
}: ListaTurnosViewProps) {
  const { terminologiaServicio } = useTenant();

  // Ordenar citas cronológicamente por hora de inicio
  const citasOrdenadas = [...citas].sort(
    (a, b) => new Date(a.inicioEstimado).getTime() - new Date(b.inicioEstimado).getTime(),
  );

  const totalCompletadas = citasOrdenadas.filter((c) => c.estado === 'completada').length;
  const totalPendientes = citasOrdenadas.filter(
    (c) => c.estado === 'programada' || c.estado === 'en_curso',
  ).length;

  return (
    <div className="flex-1 w-full max-w-4xl mx-auto px-4 pt-4 pb-24 sm:px-6 sm:py-5 md:pb-6 space-y-4">
      {/* Resumen del día */}
      <div className="rounded-xl border border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Calendar className="size-4 text-outline shrink-0" aria-hidden="true" />
          <span className="text-sm font-semibold text-foreground tabular">
            Lista de turnos · {citasOrdenadas.length}{' '}
            {citasOrdenadas.length === 1 ? 'cita' : 'citas'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="success" dot>
            {totalCompletadas} completadas
          </Badge>
          <Badge variant="warning" dot>
            {totalPendientes} pendientes
          </Badge>
        </div>
      </div>

      {/* Lista cronológica */}
      {citasOrdenadas.length > 0 ? (
        <div className="space-y-2.5">
          {citasOrdenadas.map((cita) => {
            const esMiCita = cita.empleadoId === currentUserId;
            const canEdit =
              currentUserRole === 'admin' || currentUserRole === 'recepcion' || esMiCita;

            return (
              <div key={cita.id} className="min-h-[72px]">
                <CitaCard
                  cita={cita}
                  onStatusChange={onStatusChange}
                  onCobrarClick={onCobrarClick}
                  onConsultaClick={onConsultaClick}
                  canEdit={canEdit}
                  showEmpleado
                />
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Clock />}
          title="No hay citas programadas para esta fecha"
          description={`Utiliza "Nueva cita" para agendar (${terminologiaServicio.toLowerCase()}).`}
        />
      )}
    </div>
  );
}
