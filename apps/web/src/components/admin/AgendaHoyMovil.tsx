'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Armchair,
  Clock,
  MessageCircle,
  Play,
  Plus,
  Stethoscope,
} from 'lucide-react';
import { useTenant } from '@/lib/tenant-context';
import { getTerminologiaAtencion, tieneCarnetSalud } from '@/lib/industrias';
import { construirUrlWhatsApp } from '@/lib/telefono';
import { PacienteAvatarAuth } from '@/components/pacientes/PacienteAvatar';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';
import type { CitaAgenda } from './CitaCard';

interface AgendaHoyMovilProps {
  citas: CitaAgenda[];
  currentUserId: string;
  currentUserRole: string;
  onStatusChange: (citaId: string, nuevoEstado: CitaAgenda['estado']) => void | Promise<void>;
  onCobrarClick: (cita: CitaAgenda) => void;
  onConsultaClick?: (cita: CitaAgenda) => void;
  onOpenWalkIn: () => void;
  showEmpleado?: boolean;
  errorMessage?: string | null;
  onDismissError?: () => void;
}

/**
 * Vista móvil («Hoy») del panel operativo: reúne la atención en curso,
 * los turnos siguientes con opciones plegadas y los atendidos del día plegados.
 */
export function AgendaHoyMovil({
  citas,
  currentUserId,
  currentUserRole,
  onStatusChange,
  onCobrarClick,
  onConsultaClick,
  onOpenWalkIn,
  showEmpleado = false,
  errorMessage,
  onDismissError,
}: AgendaHoyMovilProps) {
  const { slug: tenantSlug, industria } = useTenant();
  const terminologiaAtencion = getTerminologiaAtencion(industria);
  const mostrarCarnetSalud = tieneCarnetSalud(industria);

  const [localError, setLocalError] = useState<string | null>(null);
  const [citaACancelar, setCitaACancelar] = useState<CitaAgenda | null>(null);
  const [citaNoLlego, setCitaNoLlego] = useState<CitaAgenda | null>(null);
  const [marcandoNoLlego, setMarcandoNoLlego] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const cancelLockRef = useRef(false);

  const citasActivas = [...citas]
    .filter((c) => c.estado !== 'cancelada')
    .sort((a, b) => new Date(a.inicioEstimado).getTime() - new Date(b.inicioEstimado).getTime());

  const enCurso = citasActivas.filter((c) => c.estado === 'en_curso');
  const pendientes = citasActivas.filter((c) => c.estado === 'programada');
  const completadas = citasActivas.filter((c) => c.estado === 'completada');
  const ausentes = citasActivas.filter((c) => c.estado === 'ausente_strike');
  const sinConfirmar = pendientes.filter((c) => c.confirmada === false);

  const enCursoPrincipal =
    enCurso.find((c) => c.empleadoId === currentUserId) ?? enCurso[0] ?? null;
  const precioPrincipal = enCursoPrincipal
    ? Number(enCursoPrincipal.comboPrecio ?? enCursoPrincipal.servicioPrecio ?? 0)
    : 0;

  const ahora = new Date();
  const fechaHeader = format(ahora, 'EEE d MMM · HH:mm', { locale: es });

  const canEditCita = (cita: CitaAgenda) =>
    currentUserRole === 'admin' ||
    currentUserRole === 'recepcion' ||
    cita.empleadoId === currentUserId;

  const handleWhatsapp = (telefono: string) => {
    const waUrl = construirUrlWhatsApp(telefono);
    if (!waUrl) return;
    window.open(waUrl, '_blank');
  };

  const handleIniciarAtencion = async (cita: CitaAgenda) => {
    const yaEnCursoParaProfesional = citasActivas.some(
      (c) => c.estado === 'en_curso' && c.empleadoId === cita.empleadoId && c.id !== cita.id,
    );
    if (yaEnCursoParaProfesional) {
      setLocalError(terminologiaAtencion.reglaUnSoloEnAtencion);
      return;
    }
    setLocalError(null);
    await onStatusChange(cita.id, 'en_curso');
  };

  const activeError = errorMessage || localError;
  const dismissError = () => {
    setLocalError(null);
    onDismissError?.();
  };

  const getFichaHref = (cita: CitaAgenda): string | null => {
    if (mostrarCarnetSalud && cita.pacienteId) {
      return `/${tenantSlug}/admin/pacientes/${cita.pacienteId}`;
    }
    if (cita.clienteId) {
      return `/${tenantSlug}/admin/clientes/${cita.clienteId}`;
    }
    return null;
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
      {/* Cabecera Hoy */}
      <header className="flex items-center justify-between gap-2 px-4 py-2.5 min-h-[60px] border-b border-border bg-background">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight leading-tight">Hoy</h1>
          <p className="text-xs text-muted-foreground tabular truncate">{fechaHeader}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onOpenWalkIn}>
          <Plus aria-hidden="true" />
          <span>Sin reserva</span>
        </Button>
      </header>

      <div
        className={cn(
          'flex-1 px-4 py-3.5 space-y-4',
          enCursoPrincipal ? 'pb-24' : 'pb-6',
        )}
      >
        {activeError && (
          <Alert variant="destructive" onDismiss={dismissError}>
            {activeError}
          </Alert>
        )}

        {/* Aviso superior de citas sin confirmar (cuando la API envíe confirmada=false) */}
        {sinConfirmar.length > 0 && (
          <Alert
            variant="warning"
            title={`${sinConfirmar.length} ${sinConfirmar.length === 1 ? 'cita sin confirmar' : 'citas sin confirmar'}`}
          >
            <span>
              Hoy{' '}
              {sinConfirmar
                .map((c) => format(new Date(c.inicioEstimado), 'HH:mm'))
                .join(', ')}
            </span>
          </Alert>
        )}

        {/* Atención en curso */}
        <section
          className="space-y-2.5"
          aria-label={terminologiaAtencion.enCursoAriaLabel}
        >
          <h2 className="text-sm font-semibold text-foreground">
            Ahora · {terminologiaAtencion.esBarberia ? 'en la silla' : 'en atención'}
          </h2>

          {enCurso.length > 0 ? (
            <div className="space-y-3">
              {enCurso.map((cita) => {
                const precio = Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0);
                const servicioLabel = cita.comboNombre || cita.servicioNombre || 'Servicio';
                const fichaHref = getFichaHref(cita);
                const titulo = cita.pacienteNombre || cita.clienteNombre;
                const subtitulo = cita.pacienteNombre
                  ? `${servicioLabel} · ${cita.clienteNombre}${showEmpleado && cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}`
                  : `${servicioLabel}${cita.servicioDuracion ? ` · ${cita.servicioDuracion} min` : ''}${showEmpleado && cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}`;

                return (
                  <article
                    key={cita.id}
                    className="rounded-xl border border-primary-border bg-card p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="primary" dot>
                        {terminologiaAtencion.enCursoBadgeLabel}
                      </Badge>
                      <span className="text-xs text-muted-foreground tabular">
                        {format(new Date(cita.inicioEstimado), 'HH:mm')} –{' '}
                        {format(new Date(cita.finEstimado), 'HH:mm')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {mostrarCarnetSalud && cita.pacienteId && (
                        <PacienteAvatarAuth
                          pacienteId={cita.pacienteId}
                          nombre={cita.pacienteNombre ?? undefined}
                          size="md"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xl font-semibold tracking-tight text-foreground truncate">
                          {titulo}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">{subtitulo}</p>
                      </div>
                      <span className="text-xl font-semibold text-foreground tabular shrink-0">
                        ${precio.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {fichaHref && (
                        <Link
                          href={fichaHref}
                          className={cn(
                            buttonVariants({ variant: 'outline', size: 'default' }),
                            'flex-1 min-w-0',
                          )}
                        >
                          <span className="truncate">
                            {mostrarCarnetSalud ? 'Ficha' : 'Ficha del cliente'}
                          </span>
                        </Link>
                      )}
                      {onConsultaClick && cita.pacienteId && (
                        <Button
                          type="button"
                          variant="outline"
                          className="flex-1 min-w-0"
                          onClick={() => onConsultaClick(cita)}
                        >
                          <Stethoscope aria-hidden="true" />
                          <span className="truncate">
                            {cita.tieneConsulta ? 'Añadir nota' : 'Registrar consulta'}
                          </span>
                        </Button>
                      )}
                      {cita.clienteTelefono && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-lg"
                          onClick={() => handleWhatsapp(cita.clienteTelefono)}
                          aria-label={`Abrir WhatsApp de ${cita.clienteNombre}`}
                          title="Abrir WhatsApp"
                        >
                          <MessageCircle aria-hidden="true" />
                        </Button>
                      )}
                    </div>

                    {enCurso.length > 1 && canEditCita(cita) && (
                      <Button
                        type="button"
                        size="default"
                        className="w-full"
                        onClick={() => onCobrarClick(cita)}
                      >
                        Cobrar{precio > 0 ? ` $${precio.toFixed(2)}` : ''}
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={terminologiaAtencion.esBarberia ? <Armchair /> : <Clock />}
              title={terminologiaAtencion.nadieEnEspacioLabel}
              description={
                pendientes.length > 0
                  ? `Siguiente: ${pendientes[0].pacienteNombre || pendientes[0].clienteNombre} · ${format(new Date(pendientes[0].inicioEstimado), 'HH:mm')}`
                  : 'Sin citas en espera por ahora. Usa Sin reserva para un cliente presencial.'
              }
              action={
                pendientes.length > 0 && canEditCita(pendientes[0]) ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleIniciarAtencion(pendientes[0])}
                  >
                    <Play aria-hidden="true" />
                    <span>{terminologiaAtencion.iniciarAtencionLabel}</span>
                  </Button>
                ) : (
                  <Button type="button" size="sm" onClick={onOpenWalkIn}>
                    <Plus aria-hidden="true" />
                    <span>Registrar sin reserva</span>
                  </Button>
                )
              }
            />
          )}
        </section>

        {/* Lo que sigue */}
        <section className="space-y-2.5" aria-label="Sigue">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Sigue</h2>
            <span className="text-xs text-muted-foreground tabular">
              {pendientes.length} {pendientes.length === 1 ? 'pendiente' : 'pendientes'}
            </span>
          </div>

          {pendientes.length > 0 ? (
            <div className="space-y-2.5">
              {pendientes.map((cita) => {
                const precio = Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0);
                const servicioLabel = cita.comboNombre || cita.servicioNombre || 'Servicio';
                const nombre = cita.pacienteNombre
                  ? `${cita.pacienteNombre} · ${cita.clienteNombre}`
                  : cita.clienteNombre;
                const fichaHref = getFichaHref(cita);
                const editable = canEditCita(cita);
                const bloqueadoPorEnCurso = citasActivas.some(
                  (c) =>
                    c.estado === 'en_curso' &&
                    c.empleadoId === cita.empleadoId &&
                    c.id !== cita.id,
                );

                return (
                  <article
                    key={cita.id}
                    className="rounded-xl border border-border border-l-[3px] border-l-warning bg-card p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-11 shrink-0 text-sm font-semibold text-foreground tabular">
                        {format(new Date(cita.inicioEstimado), 'HH:mm')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-foreground truncate">
                          {nombre}
                        </p>
                        <p className="text-xs text-muted-foreground truncate tabular">
                          {servicioLabel} · ${precio.toFixed(2)}
                          {showEmpleado && cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}
                        </p>
                      </div>
                      {cita.confirmada === true ? (
                        <Badge variant="success">Confirmada</Badge>
                      ) : cita.confirmada === false ? (
                        <Badge variant="warning">Sin confirmar</Badge>
                      ) : (
                        <Badge variant="warning">En espera</Badge>
                      )}
                    </div>

                    {editable && (
                      <details className="rounded-xl border border-border bg-background group">
                        <summary className="min-h-12 flex items-center justify-between px-3.5 font-medium cursor-pointer list-none select-none">
                          <span>Opciones</span>
                          <span aria-hidden="true" className="text-lg text-outline group-open:hidden">
                            +
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-lg text-outline hidden group-open:inline"
                          >
                            −
                          </span>
                        </summary>
                        <div className="px-3.5 pb-3.5 flex flex-col gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={bloqueadoPorEnCurso}
                            onClick={() => void handleIniciarAtencion(cita)}
                            title={
                              bloqueadoPorEnCurso
                                ? terminologiaAtencion.reglaUnSoloEnAtencion
                                : terminologiaAtencion.iniciarAtencionLabel
                            }
                          >
                            {terminologiaAtencion.iniciarAtencionLabel}
                          </Button>
                          {bloqueadoPorEnCurso && (
                            <p className="text-xs text-muted-foreground">
                              {terminologiaAtencion.reglaUnSoloEnAtencion}
                            </p>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => onCobrarClick(cita)}
                          >
                            Cobrar sin iniciar
                          </Button>
                          {fichaHref && (
                            <Link
                              href={fichaHref}
                              className={buttonVariants({ variant: 'outline', size: 'default' })}
                            >
                              Ver ficha
                            </Link>
                          )}
                          {onConsultaClick && cita.pacienteId && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => onConsultaClick(cita)}
                            >
                              {cita.tieneConsulta ? 'Añadir nota' : 'Registrar consulta'}
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setCitaNoLlego(cita)}
                          >
                            No llegó
                          </Button>
                          <Button
                            type="button"
                            variant="destructive-soft"
                            onClick={() => setCitaACancelar(cita)}
                          >
                            Cancelar cita
                          </Button>
                        </div>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No hay más citas pendientes hoy.</p>
          )}
        </section>

        {/* Atendidos hoy (plegado por defecto) */}
        <details className="rounded-xl border border-border bg-card group">
          <summary className="min-h-12 flex items-center justify-between px-3.5 font-medium cursor-pointer list-none select-none">
            <span>Atendidos hoy ({completadas.length})</span>
            <span aria-hidden="true" className="text-lg text-outline group-open:hidden">
              +
            </span>
            <span aria-hidden="true" className="text-lg text-outline hidden group-open:inline">
              −
            </span>
          </summary>
          <div className="px-3.5 pb-3.5 space-y-2">
            {completadas.length > 0 ? (
              completadas.map((c) => {
                const precio = Number(c.comboPrecio ?? c.servicioPrecio ?? 0);
                const nombre = c.pacienteNombre
                  ? `${c.pacienteNombre} · ${c.clienteNombre}`
                  : c.clienteNombre;
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 text-sm py-1 border-b border-border last:border-b-0"
                  >
                    <span className="truncate tabular">
                      {format(new Date(c.inicioEstimado), 'HH:mm')} · {nombre}
                    </span>
                    <Badge variant="success" className="shrink-0 tabular">
                      Pagado ${precio.toFixed(2)}
                    </Badge>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-muted-foreground">
                Aún no hay atenciones cobradas hoy.
              </p>
            )}
            {ausentes.length > 0 && (
              <p className="text-xs text-muted-foreground pt-1">
                {ausentes.length} {ausentes.length === 1 ? 'ausente' : 'ausentes'} hoy.
              </p>
            )}
          </div>
        </details>
      </div>

      {/* Botón fijo abajo encima de la barra de navegación móvil */}
      {enCursoPrincipal && canEditCita(enCursoPrincipal) && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 backdrop-blur-md px-4 py-2.5">
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => onCobrarClick(enCursoPrincipal)}
          >
            Cobrar{precioPrincipal > 0 ? ` $${precioPrincipal.toFixed(2)}` : ''}
          </Button>
        </div>
      )}

      {/* Confirmación antes de registrar inasistencia: suma un strike al cliente */}
      <ConfirmDialog
        open={Boolean(citaNoLlego)}
        onOpenChange={(open) => {
          if (!open) setCitaNoLlego(null);
        }}
        title="¿Marcar como no llegó?"
        description={
          citaNoLlego
            ? `Se registrará una inasistencia (strike) para ${citaNoLlego.clienteNombre} y la cita de las ${format(new Date(citaNoLlego.inicioEstimado), 'HH:mm')} quedará como ausente.`
            : ''
        }
        confirmLabel="Marcar no llegó"
        cancelLabel="Volver"
        variant="destructive"
        loading={marcandoNoLlego}
        onConfirm={async () => {
          if (!citaNoLlego || marcandoNoLlego) return;
          setMarcandoNoLlego(true);
          try {
            await onStatusChange(citaNoLlego.id, 'ausente_strike');
            setCitaNoLlego(null);
          } finally {
            setMarcandoNoLlego(false);
          }
        }}
      />

      {/* Confirmación obligatoria antes de cancelar (Fase 24) */}
      <ConfirmDialog
        open={Boolean(citaACancelar)}
        onOpenChange={(open) => {
          if (!open) setCitaACancelar(null);
        }}
        title="¿Cancelar esta cita?"
        description={
          citaACancelar
            ? `Se cancelará la cita de ${citaACancelar.clienteNombre} (${citaACancelar.comboNombre || citaACancelar.servicioNombre || 'Servicio'}) de las ${format(new Date(citaACancelar.inicioEstimado), 'HH:mm')}.`
            : ''
        }
        confirmLabel="Cancelar cita"
        cancelLabel="Volver"
        variant="destructive"
        loading={canceling}
        onConfirm={async () => {
          if (!citaACancelar || cancelLockRef.current) return;
          cancelLockRef.current = true;
          setCanceling(true);
          try {
            await onStatusChange(citaACancelar.id, 'cancelada');
            setCitaACancelar(null);
          } finally {
            cancelLockRef.current = false;
            setCanceling(false);
          }
        }}
      />
    </div>
  );
}
