'use client';

import React, { useEffect, useState, useRef } from 'react';
import { format, isSameDay } from 'date-fns';
import { Calendar } from 'lucide-react';
import { CitaAgenda, CitaCard } from './CitaCard';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';

interface EmpleadoColumn {
  id: string;
  nombreCompleto: string;
  rol: string;
}

interface TimelineGridProps {
  empleados: EmpleadoColumn[];
  citas: CitaAgenda[];
  selectedDate: Date;
  currentUserId: string;
  currentUserRole: string;
  onStatusChange: (citaId: string, nuevoEstado: CitaAgenda['estado']) => void;
  onCobrarClick?: (cita: CitaAgenda) => void;
  onConsultaClick?: (cita: CitaAgenda) => void;
}

const START_HOUR = 8; // 08:00
const END_HOUR = 20;  // 20:00
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOUR_HEIGHT = 120; // 120px por hora -> 30 min = 60px, evita solapamiento en turnos consecutivos

export function TimelineGrid({
  empleados,
  citas,
  selectedDate,
  currentUserId,
  currentUserRole,
  onStatusChange,
  onCobrarClick,
  onConsultaClick,
}: TimelineGridProps) {
  const [nowInfo, setNowInfo] = useState<{ percent: number; label: string } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll a la primera cita del día o a la hora actual
  useEffect(() => {
    if (!scrollContainerRef.current) return;

    let targetHour = START_HOUR;

    if (citas && citas.length > 0) {
      const earliestTime = Math.min(
        ...citas.map((c) => new Date(c.inicioEstimado).getHours()),
      );
      if (earliestTime >= START_HOUR && earliestTime <= END_HOUR) {
        targetHour = earliestTime;
      }
    } else {
      const currentHour = new Date().getHours();
      if (currentHour >= START_HOUR && currentHour <= END_HOUR) {
        targetHour = currentHour;
      }
    }

    const hourOffsetPixels = (targetHour - START_HOUR) * HOUR_HEIGHT;
    scrollContainerRef.current.scrollTop = Math.max(0, hourOffsetPixels - 24);
  }, [citas, selectedDate]);

  // Calcular la posición de la línea de hora actual
  useEffect(() => {
    function calculateNow() {
      const now = new Date();
      if (!isSameDay(now, selectedDate)) {
        setNowInfo(null);
        return;
      }

      const hours = now.getHours() + now.getMinutes() / 60;
      if (hours < START_HOUR || hours > END_HOUR) {
        setNowInfo(null);
        return;
      }

      setNowInfo({
        percent: ((hours - START_HOUR) / TOTAL_HOURS) * 100,
        label: format(now, 'HH:mm'),
      });
    }

    calculateNow();
    const interval = setInterval(calculateNow, 60000);
    return () => clearInterval(interval);
  }, [selectedDate]);

  if (empleados.length === 0) {
    return (
      <div className="flex-1 px-4 py-6 sm:px-6">
        <EmptyState
          icon={<Calendar />}
          title="Sin profesionales para mostrar"
          description="No hay profesionales activos asignados a esta vista."
        />
      </div>
    );
  }

  const hoursArray = Array.from({ length: TOTAL_HOURS }, (_, i) => START_HOUR + i);
  const gridHeight = TOTAL_HOURS * HOUR_HEIGHT;

  return (
    <div
      ref={scrollContainerRef}
      className="w-full flex-1 overflow-x-auto overflow-y-auto bg-background px-4 py-3 sm:px-6 sm:py-4"
    >
      <div
        className={`${
          empleados.length === 1 ? 'w-full max-w-3xl mx-auto' : 'min-w-[720px]'
        } flex flex-col rounded-xl border border-border bg-card overflow-hidden`}
        style={
          empleados.length > 1
            ? { minWidth: `${Math.max(720, 72 + empleados.length * 210)}px` }
            : undefined
        }
      >
        {/* Cabecera de columnas por profesional */}
        <div className="flex border-b border-border bg-surface sticky top-0 z-20">
          <div className="w-[72px] shrink-0 border-r border-border px-2 py-3 flex items-center justify-center text-xs font-medium text-muted-foreground">
            Hora
          </div>

          <div className="flex-1 grid grid-flow-col auto-cols-fr divide-x divide-border">
            {empleados.map((empleado) => {
              const citasEmpleado = citas.filter((c) => c.empleadoId === empleado.id);
              const totalEmpleado = citasEmpleado
                .filter((c) => c.estado !== 'cancelada' && c.estado !== 'ausente_strike')
                .reduce((acc, c) => acc + Number(c.comboPrecio ?? c.servicioPrecio ?? 0), 0);
              const isSingleColumn = empleados.length === 1;

              return (
                <div
                  key={empleado.id}
                  className={
                    isSingleColumn
                      ? 'px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0'
                      : 'px-3 py-2.5 flex flex-col gap-1 min-w-0'
                  }
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar
                      name={empleado.nombreCompleto}
                      size="sm"
                      selected={empleado.id === currentUserId}
                    />
                    <span className="text-[13px] font-semibold text-foreground truncate min-w-0">
                      {empleado.nombreCompleto}
                    </span>
                    {empleado.id === currentUserId && (
                      <Badge
                        variant="primary"
                        className="px-1.5 py-0 text-[10px] leading-4 shrink-0"
                      >
                        Tú
                      </Badge>
                    )}
                  </div>
                  <span
                    className={
                      isSingleColumn
                        ? 'text-xs text-muted-foreground tabular whitespace-nowrap shrink-0'
                        : 'pl-9 text-xs text-muted-foreground tabular whitespace-nowrap truncate'
                    }
                  >
                    {citasEmpleado.length} {citasEmpleado.length === 1 ? 'cita' : 'citas'} · $
                    {totalEmpleado.toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cuerpo de la grilla horaria */}
        <div className="relative flex-1 flex" style={{ height: `${gridHeight}px` }}>
          {/* Columna lateral de horas */}
          <div className="w-[72px] shrink-0 border-r border-border bg-surface relative">
            {hoursArray.map((hour) => (
              <div
                key={hour}
                style={{ height: `${HOUR_HEIGHT}px` }}
                className="border-b border-border/60 last:border-b-0 pr-2.5 pt-1.5 text-right text-xs font-medium text-muted-foreground tabular"
              >
                {hour.toString().padStart(2, '0')}:00
              </div>
            ))}

            {/* Píldora con hora actual sobre el gutter */}
            {nowInfo && (
              <div
                aria-hidden="true"
                className="absolute right-1.5 -translate-y-1/2 z-30 pointer-events-none"
                style={{ top: `${nowInfo.percent}%` }}
              >
                <span className="inline-flex items-center rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-semibold text-destructive-foreground tabular leading-none shadow-2xs">
                  {nowInfo.label}
                </span>
              </div>
            )}
          </div>

          {/* Columnas de citas */}
          <div className="flex-1 grid grid-flow-col auto-cols-fr divide-x divide-border relative">
            {/* Líneas horizontales de horas y medias horas */}
            <div className="absolute inset-0 flex flex-col pointer-events-none">
              {hoursArray.map((hour) => (
                <div
                  key={hour}
                  style={{ height: `${HOUR_HEIGHT}px` }}
                  className="w-full border-b border-border last:border-b-0 flex flex-col"
                >
                  <div className="flex-1 border-b border-border/40" />
                  <div className="flex-1" />
                </div>
              ))}
            </div>

            {/* Línea de hora actual */}
            {nowInfo && (
              <div
                aria-label={`Hora actual ${nowInfo.label}`}
                className="absolute left-0 right-0 z-20 -translate-y-1/2 flex items-center pointer-events-none"
                style={{ top: `${nowInfo.percent}%` }}
              >
                <div className="size-2 rounded-full bg-destructive -ml-1 shrink-0" />
                <div className="w-full h-[1.5px] bg-destructive" />
              </div>
            )}

            {/* Citas por profesional */}
            {empleados.map((empleado) => {
              const citasEmpleado = citas.filter((c) => c.empleadoId === empleado.id);
              const esMiCita = empleado.id === currentUserId;
              const canEdit =
                currentUserRole === 'admin' || currentUserRole === 'recepcion' || esMiCita;

              return (
                <div key={empleado.id} className="relative h-full">
                  {citasEmpleado.map((cita) => {
                    const inicioDate = new Date(cita.inicioEstimado);
                    const finDate = new Date(cita.finEstimado);

                    const inicioHoras = inicioDate.getHours() + inicioDate.getMinutes() / 60;
                    const finHoras = finDate.getHours() + finDate.getMinutes() / 60;

                    const topPx = Math.max(0, (inicioHoras - START_HOUR) * HOUR_HEIGHT);
                    const rawHeight = (finHoras - inicioHoras) * HOUR_HEIGHT;
                    const heightPx = Math.max(56, rawHeight - 2);

                    return (
                      <div
                        key={cita.id}
                        className="absolute left-1.5 right-1.5 z-10 hover:z-30"
                        style={{
                          top: `${topPx + 1}px`,
                          height: `${heightPx}px`,
                        }}
                      >
                        <CitaCard
                          cita={cita}
                          onStatusChange={onStatusChange}
                          onCobrarClick={onCobrarClick}
                          onConsultaClick={onConsultaClick}
                          canEdit={canEdit}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
