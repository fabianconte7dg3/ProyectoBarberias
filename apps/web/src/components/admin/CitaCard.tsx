'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  MoreVertical,
  Phone,
  AlertTriangle,
  XCircle,
  Play,
  DollarSign,
  Users,
  PawPrint,
  Stethoscope,
} from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useTenant } from '@/lib/tenant-context';
import { getTerminologiaAtencion, tieneCarnetSalud } from '@/lib/industrias';
import { construirUrlWhatsApp } from '@/lib/telefono';
import { cn } from '@/lib/utils';

export interface CitaAgenda {
  id: string;
  inicioEstimado: string;
  finEstimado: string;
  estado: 'programada' | 'en_curso' | 'completada' | 'cancelada' | 'ausente_strike';
  origen: 'web_cliente' | 'recepcion_walkin' | 'manual';
  empleadoId: string;
  empleadoNombre: string;
  clienteId: string;
  clienteNombre: string;
  clienteTelefono: string;
  servicioId: string | null;
  servicioNombre: string | null;
  servicioPrecio: number | null;
  servicioDuracion: number;
  comboId?: string | null;
  comboNombre?: string | null;
  comboPrecio?: number | null;
  pacienteId?: string | null;
  pacienteNombre?: string | null;
  grupoReservaId?: string | null;
  tieneConsulta?: boolean;
  confirmada?: boolean;
}

interface CitaCardProps {
  cita: CitaAgenda;
  onStatusChange: (citaId: string, nuevoEstado: CitaAgenda['estado']) => void | Promise<void>;
  onCobrarClick?: (cita: CitaAgenda) => void;
  /** Solo se pasa a quien puede registrar consultas (veterinaria). */
  onConsultaClick?: (cita: CitaAgenda) => void;
  canEdit: boolean;
  showEmpleado?: boolean;
}

const ESTADOS_CONFIG: Record<
  CitaAgenda['estado'],
  {
    label: string;
    badgeVariant: NonNullable<BadgeProps['variant']>;
    cardClass: string;
  }
> = {
  programada: {
    label: 'En espera',
    badgeVariant: 'warning',
    cardClass: 'bg-card border-border border-l-[3px] border-l-warning',
  },
  en_curso: {
    label: 'En silla',
    badgeVariant: 'primary',
    cardClass: 'bg-primary-soft border-primary-border border-l-[3px] border-l-primary',
  },
  completada: {
    label: 'Completada',
    badgeVariant: 'success',
    cardClass: 'bg-card border-border border-l-[3px] border-l-success',
  },
  cancelada: {
    label: 'Cancelada',
    badgeVariant: 'neutral',
    cardClass: 'bg-surface border-border border-l-[3px] border-l-border-strong opacity-65',
  },
  ausente_strike: {
    label: 'Ausente',
    badgeVariant: 'destructive',
    cardClass: 'bg-destructive-soft/60 border-destructive-border border-l-[3px] border-l-destructive',
  },
};

export function CitaCard({
  cita,
  onStatusChange,
  onCobrarClick,
  onConsultaClick,
  canEdit,
  showEmpleado = false,
}: CitaCardProps) {
  const [showPopover, setShowPopover] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [confirmNoLlegoOpen, setConfirmNoLlegoOpen] = useState(false);
  const [marcandoNoLlego, setMarcandoNoLlego] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const cancelLockRef = useRef(false);
  const { slug: tenantSlug, industria } = useTenant();
  const terminologiaAtencion = getTerminologiaAtencion(industria);
  const mostrarFichaPaciente = Boolean(cita.pacienteId && tieneCarnetSalud(industria));

  const inicio = new Date(cita.inicioEstimado);
  const fin = new Date(cita.finEstimado);
  const config = ESTADOS_CONFIG[cita.estado] || ESTADOS_CONFIG.programada;
  const estadoLabel =
    cita.estado === 'en_curso' ? terminologiaAtencion.enCursoLabel : config.label;
  const precio = Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0);
  const servicioLabel = cita.comboNombre || cita.servicioNombre || 'Servicio';
  const puedeEditarEstado =
    canEdit && cita.estado !== 'completada' && cita.estado !== 'cancelada';

  const handleWhatsappClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const waUrl = construirUrlWhatsApp(cita.clienteTelefono);
    if (!waUrl) return;
    window.open(waUrl, '_blank');
  };

  return (
    <div
      className={cn(
        'relative w-full h-full rounded-lg border px-2.5 py-1.5 shadow-2xs transition-shadow hover:shadow-sm flex flex-col justify-between gap-1',
        config.cardClass,
        showPopover && 'z-40',
      )}
    >
      {/* Fila superior: Horario + Estado + Acciones */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] font-medium text-muted-foreground tabular">
          <span className="truncate">
            {format(inicio, 'HH:mm')} – {format(fin, 'HH:mm')}
          </span>
          {cita.grupoReservaId && (
            <span
              title="Parte de una visita grupal (cliente + acompañante)"
              className="inline-flex items-center rounded bg-surface-hover px-1 py-0.5 text-muted-foreground shrink-0"
            >
              <Users className="size-3" aria-hidden="true" />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Badge
            variant={config.badgeVariant}
            dot={cita.estado !== 'cancelada'}
            className="px-2 py-0 text-[11px] leading-4"
          >
            {estadoLabel}
          </Badge>

          {puedeEditarEstado && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowPopover((prev) => !prev);
              }}
              aria-label="Opciones de cita"
              aria-expanded={showPopover}
              title="Opciones"
              className={cn(
                'inline-flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer relative z-20',
                showEmpleado ? 'size-10 sm:size-7' : 'size-6',
              )}
            >
              <MoreVertical className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Fila inferior: Cliente · Servicio (+ profesional en vista lista) y Precio */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        {showEmpleado ? (
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className={cn(
                'font-semibold text-[13px] text-foreground truncate',
                cita.estado === 'cancelada' && 'line-through',
              )}
            >
              {cita.clienteNombre}
              {cita.pacienteNombre ? ` · ${cita.pacienteNombre}` : ''}
            </div>
            <div className="text-xs text-muted-foreground truncate">
              {servicioLabel}
              {cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}
            </div>
          </div>
        ) : (
          <div className="min-w-0 flex-1 flex items-baseline gap-1.5 text-xs">
            <span
              className={cn(
                'font-semibold text-[13px] text-foreground truncate',
                cita.estado === 'cancelada' && 'line-through',
              )}
            >
              {cita.clienteNombre}
              {cita.pacienteNombre ? ` · ${cita.pacienteNombre}` : ''}
            </span>
            <span className="text-muted-foreground truncate">
              · {servicioLabel}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {mostrarFichaPaciente && (
            <Link
              href={`/${tenantSlug}/admin/pacientes/${cita.pacienteId}`}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Ver ficha de ${cita.pacienteNombre || 'mascota'}`}
              title="Ver ficha y carnet"
              className={cn(
                'inline-flex items-center justify-center rounded-md text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                showEmpleado ? 'size-10 sm:size-7' : 'size-6',
              )}
            >
              <PawPrint className="size-3.5" aria-hidden="true" />
            </Link>
          )}
          {onConsultaClick &&
            cita.pacienteId &&
            cita.estado !== 'cancelada' &&
            cita.estado !== 'ausente_strike' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onConsultaClick(cita);
                }}
                aria-label={`${cita.tieneConsulta ? 'Añadir nota a la consulta' : 'Registrar consulta'} de ${cita.pacienteNombre || 'mascota'}`}
                title={
                  cita.tieneConsulta
                    ? 'Consulta registrada (añadir otra nota)'
                    : 'Registrar consulta'
                }
                className={cn(
                  'inline-flex items-center justify-center rounded-md transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer',
                  cita.tieneConsulta ? 'text-success' : 'text-primary',
                  showEmpleado ? 'size-10 sm:size-7' : 'size-6',
                )}
              >
                <Stethoscope className="size-3.5" aria-hidden="true" />
              </button>
            )}
          {cita.clienteTelefono && (
            <button
              type="button"
              onClick={handleWhatsappClick}
              aria-label={`Abrir WhatsApp de ${cita.clienteNombre}`}
              title="Abrir WhatsApp"
              className={cn(
                'inline-flex items-center justify-center rounded-md text-success transition-colors hover:bg-success-soft focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer',
                showEmpleado ? 'size-10 sm:size-7' : 'size-6',
              )}
            >
              <Phone className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <span className="text-[12.5px] font-semibold text-foreground tabular">
            ${precio.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Popover de cambio rápido de estado */}
      {puedeEditarEstado && showPopover && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.stopPropagation();
              setShowPopover(false);
            }}
          />

          <div
            role="menu"
            className="absolute right-1.5 top-8 z-50 w-52 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground border-b border-border mb-1">
              Cambiar estado
            </div>

            {cita.estado !== 'en_curso' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onStatusChange(cita.id, 'en_curso');
                  setShowPopover(false);
                }}
                className="w-full flex items-center gap-2 min-h-10 sm:min-h-8 px-2.5 py-1.5 text-xs font-medium rounded-lg text-primary hover:bg-primary-soft transition-colors cursor-pointer"
              >
                <Play className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{terminologiaAtencion.iniciarAtencionLabel}</span>
              </button>
            )}

            {onCobrarClick && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCobrarClick(cita);
                  setShowPopover(false);
                }}
                className="w-full flex items-center gap-2 min-h-10 sm:min-h-8 px-2.5 py-1.5 text-xs font-semibold rounded-lg text-success hover:bg-success-soft transition-colors cursor-pointer"
              >
                <DollarSign className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Cobrar cita</span>
              </button>
            )}

            {cita.estado !== 'ausente_strike' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowPopover(false);
                  setConfirmNoLlegoOpen(true);
                }}
                className="w-full flex items-center gap-2 min-h-10 sm:min-h-8 px-2.5 py-1.5 text-xs font-medium rounded-lg text-destructive hover:bg-destructive-soft transition-colors cursor-pointer"
              >
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Marcar ausente (Strike)</span>
              </button>
            )}

            {mostrarFichaPaciente && (
              <Link
                href={`/${tenantSlug}/admin/pacientes/${cita.pacienteId}`}
                role="menuitem"
                onClick={() => setShowPopover(false)}
                className="w-full flex items-center gap-2 min-h-10 sm:min-h-8 px-2.5 py-1.5 text-xs font-medium rounded-lg text-foreground hover:bg-surface-hover transition-colors"
              >
                <PawPrint className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Ver ficha</span>
              </Link>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowPopover(false);
                setConfirmCancelOpen(true);
              }}
              className="w-full flex items-center gap-2 min-h-10 sm:min-h-8 px-2.5 py-1.5 text-xs font-medium rounded-lg text-muted-foreground hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
            >
              <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Cancelar cita</span>
            </button>
          </div>
        </>
      )}

      {/* Confirmación antes de registrar inasistencia: suma un strike al cliente */}
      <ConfirmDialog
        open={confirmNoLlegoOpen}
        onOpenChange={setConfirmNoLlegoOpen}
        title="¿Marcar como no llegó?"
        description={`Se registrará una inasistencia (strike) para ${cita.clienteNombre} y la cita de las ${format(inicio, 'HH:mm')} quedará como ausente.`}
        confirmLabel="Marcar no llegó"
        cancelLabel="Volver"
        variant="destructive"
        loading={marcandoNoLlego}
        onConfirm={async () => {
          if (marcandoNoLlego) return;
          setMarcandoNoLlego(true);
          try {
            await onStatusChange(cita.id, 'ausente_strike');
            setConfirmNoLlegoOpen(false);
          } finally {
            setMarcandoNoLlego(false);
          }
        }}
      />

      <ConfirmDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="¿Cancelar esta cita?"
        description={`Se cancelará la cita de ${cita.clienteNombre} (${servicioLabel}) de las ${format(inicio, 'HH:mm')}.`}
        confirmLabel="Cancelar cita"
        cancelLabel="Volver"
        variant="destructive"
        loading={canceling}
        onConfirm={async () => {
          if (cancelLockRef.current) return;
          cancelLockRef.current = true;
          setCanceling(true);
          try {
            await onStatusChange(cita.id, 'cancelada');
            setConfirmCancelOpen(false);
          } finally {
            cancelLockRef.current = false;
            setCanceling(false);
          }
        }}
      />
    </div>
  );
}
