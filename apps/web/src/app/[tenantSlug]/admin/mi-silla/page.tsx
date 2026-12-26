'use client';

import { PacienteAvatarAuth } from '@/components/pacientes/PacienteAvatar';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { format, differenceInMinutes } from 'date-fns';
import { es } from 'date-fns/locale';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useTenant } from '@/lib/tenant-context';
import { getTerminologiaAtencion, tieneCarnetSalud } from '@/lib/industrias';
import { construirUrlWhatsApp } from '@/lib/telefono';
import { IndustryIcon } from '@/components/shared/IndustryIcon';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { AgendaHoyMovil } from '@/components/admin/AgendaHoyMovil';
import { CitaAgenda } from '@/components/admin/CitaCard';
import { QuickWalkInModal } from '@/components/admin/QuickWalkInModal';
import { CobrarCitaModal } from '@/components/admin/CobrarCitaModal';
import { ConsultaDialog } from '@/components/clinica/ConsultaDialog';
import { useAdminStore } from '@/lib/adminStore';
import { MiDesempenoModal } from '@/components/admin/MiDesempenoModal';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/ui/stat-card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DollarSign,
  HandCoins,
  Timer,
  Play,
  Phone,
  Plus,
  MoreVertical,
  AlertTriangle,
  XCircle,
  Award,
  CreditCard,
  Armchair,
  Clock,
  PawPrint,
  Stethoscope,
} from 'lucide-react';

interface MiDesempenoHoy {
  totalCitas: number;
  comisionTotal: number;
  propinaTotal: number;
}

export default function MiSillaPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const { nombreComercial, terminologiaServicio, terminologiaCliente, industria } = useTenant();
  const terminologiaAtencion = getTerminologiaAtencion(industria);
  const mostrarCarnetSalud = tieneCarnetSalud(industria);
  const esSoporte = useAdminStore((s) => Boolean(s.impersonation?.active));
  const puedeConsultar = mostrarCarnetSalud && !esSoporte;
  const isMobile = useIsMobile();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'empleado',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  const [citas, setCitas] = useState<CitaAgenda[]>([]);
  const [desempeno, setDesempeno] = useState<MiDesempenoHoy | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isWalkInOpen, setIsWalkInOpen] = useState(false);
  const [citaParaCobrar, setCitaParaCobrar] = useState<CitaAgenda | null>(null);
  const [citaParaConsulta, setCitaParaConsulta] = useState<CitaAgenda | null>(null);
  const [isMiDesempenoOpen, setIsMiDesempenoOpen] = useState(false);
  const [menuAbierto, setMenuAbierto] = useState<string | null>(null);
  const [citaACancelar, setCitaACancelar] = useState<CitaAgenda | null>(null);
  const [canceling, setCanceling] = useState(false);
  const cancelLockRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const hoyStr = format(new Date(), 'yyyy-MM-dd');
      const [citasData, desempenoData] = await Promise.all([
        fetchApi<CitaAgenda[]>(`/citas?fecha=${hoyStr}`),
        fetchApi<MiDesempenoHoy>(`/reportes/mi-desempeno?desde=${hoyStr}&hasta=${hoyStr}`),
      ]);
      setCitas(citasData);
      setDesempeno(desempenoData);
    } catch (err) {
      console.error('Error cargando Mi Silla:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canRender) return;
    void (async () => {
      await loadData();
    })();

    // Mismo patrón de polling que la agenda operativa: refresca cada 30s
    // solo si la pestaña está visible.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadData();
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadData();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [canRender, loadData]);

  const handleStatusChange = async (citaId: string, nuevoEstado: CitaAgenda['estado']) => {
    const estadoAnterior = citas.find((c) => c.id === citaId)?.estado;
    if (!estadoAnterior) return;

    if (nuevoEstado === 'en_curso' && citas.some((c) => c.estado === 'en_curso' && c.id !== citaId)) {
      setActionError(terminologiaAtencion.reglaUnSoloEnAtencion);
      setMenuAbierto(null);
      return;
    }

    setActionError(null);
    setCitas((prev) => prev.map((c) => (c.id === citaId ? { ...c, estado: nuevoEstado } : c)));
    setMenuAbierto(null);

    try {
      await fetchApi(`/citas/${citaId}/estado`, {
        method: 'PATCH',
        body: JSON.stringify({ estado: nuevoEstado }),
      });
    } catch (err) {
      console.error('Error al cambiar estado de cita:', err);
      setActionError(mensajeDeError(err) || 'Error al cambiar estado');
      setCitas((prev) => prev.map((c) => (c.id === citaId ? { ...c, estado: estadoAnterior } : c)));
    }
  };

  const handleWhatsapp = (telefono: string) => {
    const waUrl = construirUrlWhatsApp(telefono);
    if (!waUrl) return;
    window.open(waUrl, '_blank');
  };

  if (!canRender || !currentUser) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background text-muted-foreground text-sm font-medium p-6">
        Verificando sesión...
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background text-muted-foreground text-sm font-medium p-6">
        {terminologiaAtencion.cargandoMiEspacioLabel}
      </div>
    );
  }

  const citasActivas = [...citas]
    .filter((c) => c.estado !== 'cancelada')
    .sort((a, b) => new Date(a.inicioEstimado).getTime() - new Date(b.inicioEstimado).getTime());

  const enSilla = citasActivas.find((c) => c.estado === 'en_curso');
  const pendientes = citasActivas.filter((c) => c.estado === 'programada');
  const completadas = citasActivas.filter((c) => c.estado === 'completada');
  const otras = citasActivas.filter((c) => c.estado === 'ausente_strike');

  const tiempoPromedioMin =
    completadas.length > 0
      ? Math.round(
          completadas.reduce(
            (sum, c) => sum + differenceInMinutes(new Date(c.finEstimado), new Date(c.inicioEstimado)),
            0,
          ) / completadas.length,
        )
      : 0;

  const ahora = new Date();
  const duracionEnSillaMin = enSilla
    ? Math.max(1, differenceInMinutes(new Date(enSilla.finEstimado), new Date(enSilla.inicioEstimado)))
    : 0;
  const progresoEnSilla = enSilla
    ? Math.min(
        100,
        Math.max(
          0,
          (differenceInMinutes(ahora, new Date(enSilla.inicioEstimado)) / duracionEnSillaMin) * 100,
        ),
      )
    : 0;
  const precioEnSilla = enSilla ? Number(enSilla.comboPrecio ?? enSilla.servicioPrecio ?? 0) : 0;

  const sinCitasHoy =
    !enSilla && pendientes.length === 0 && completadas.length === 0 && otras.length === 0;

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
      {isMobile ? (
        <AgendaHoyMovil
          citas={citas}
          currentUserId={currentUser.id}
          currentUserRole={currentUser.rol}
          onStatusChange={handleStatusChange}
          onCobrarClick={(cita) => setCitaParaCobrar(cita)}
          onConsultaClick={puedeConsultar ? setCitaParaConsulta : undefined}
          onOpenWalkIn={() => setIsWalkInOpen(true)}
          errorMessage={actionError}
          onDismissError={() => setActionError(null)}
        />
      ) : (
        <>
          <AdminPageHeader
        eyebrow={
          <>
            <span aria-hidden="true" className="size-2 rounded-full bg-primary shrink-0" />
            <span className="truncate">
              {nombreComercial} · {currentUser.nombreCompleto}
            </span>
          </>
        }
        title={terminologiaAtencion.miEspacioLabel}
        description="Tu cola de trabajo de hoy"
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setIsMiDesempenoOpen(true)}
          title="Ver mis comisiones e ingresos"
        >
          <Award aria-hidden="true" />
          <span>Mi desempeño</span>
        </Button>
        <Button type="button" size="sm" onClick={() => setIsWalkInOpen(true)}>
          <Plus aria-hidden="true" />
          <span>Walk-in</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {actionError && (
          <Alert variant="destructive" onDismiss={() => setActionError(null)}>
            {actionError}
          </Alert>
        )}

        {/* 1. Primero: cliente actualmente en la silla con botón Cobrar */}
        {enSilla ? (
          <section aria-label={terminologiaAtencion.enCursoAriaLabel}>
            <Card className="border-primary-border p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <Badge variant="primary" dot>
                  {terminologiaAtencion.enCursoBadgeLabel}
                </Badge>
                <span className="text-xs text-muted-foreground tabular">
                  {format(new Date(enSilla.inicioEstimado), 'HH:mm')} –{' '}
                  {format(new Date(enSilla.finEstimado), 'HH:mm')} · {duracionEnSillaMin} min
                </span>
              </div>

              <div className="flex items-start justify-between gap-3">
                {mostrarCarnetSalud && enSilla.pacienteId && (
                  <PacienteAvatarAuth
                    pacienteId={enSilla.pacienteId}
                    nombre={enSilla.pacienteNombre ?? undefined}
                    size="md"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground truncate">
                    {enSilla.clienteNombre}
                  </h2>
                  <p className="text-sm text-muted-foreground truncate">
                    {enSilla.comboNombre || enSilla.servicioNombre}
                    {enSilla.pacienteNombre ? ` · ${enSilla.pacienteNombre}` : ''}
                  </p>
                </div>
                <span className="text-lg sm:text-xl font-semibold text-foreground tabular shrink-0">
                  ${precioEnSilla.toFixed(2)}
                </span>
              </div>

              <div
                aria-hidden="true"
                className="h-1.5 w-full bg-surface rounded-full overflow-hidden"
              >
                <div
                  className="h-full bg-primary transition-all duration-500"
                  style={{ width: `${progresoEnSilla}%` }}
                />
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <Button
                  type="button"
                  size="lg"
                  className="flex-1"
                  onClick={() => setCitaParaCobrar(enSilla)}
                >
                  <CreditCard aria-hidden="true" />
                  <span>
                    Cobrar{precioEnSilla > 0 ? ` $${precioEnSilla.toFixed(2)}` : ''}
                  </span>
                </Button>
                {mostrarCarnetSalud && enSilla.pacienteId && (
                  <Link
                    href={`/${tenantSlug}/admin/pacientes/${enSilla.pacienteId}`}
                    className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'shrink-0')}
                    aria-label={`Ver ficha de ${enSilla.pacienteNombre || 'mascota'}`}
                  >
                    <PawPrint aria-hidden="true" />
                    <span>Ficha</span>
                  </Link>
                )}
                {enSilla.clienteTelefono && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-lg"
                    onClick={() => handleWhatsapp(enSilla.clienteTelefono)}
                    aria-label="Abrir WhatsApp"
                    title="Abrir WhatsApp"
                  >
                    <Phone aria-hidden="true" />
                  </Button>
                )}
              </div>
              {puedeConsultar && enSilla.pacienteId && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => setCitaParaConsulta(enSilla)}
                >
                  <Stethoscope aria-hidden="true" />
                  <span>
                    {enSilla.tieneConsulta ? 'Añadir nota a la consulta' : 'Registrar consulta'}
                  </span>
                </Button>
              )}
            </Card>
          </section>
        ) : (
          <section aria-label={terminologiaAtencion.nadieEnEspacioLabel}>
            <EmptyState
              icon={terminologiaAtencion.esBarberia ? <Armchair /> : <Clock />}
              title={terminologiaAtencion.nadieEnEspacioLabel}
              description={
                pendientes.length > 0
                  ? `Siguiente: ${pendientes[0].clienteNombre} · ${format(new Date(pendientes[0].inicioEstimado), 'HH:mm')}`
                  : sinCitasHoy
                    ? 'Sin citas agendadas para hoy. Usa Walk-in para registrar un cliente presencial.'
                    : 'No tienes turnos pendientes por ahora. Usa Walk-in para registrar un cliente presencial.'
              }
              action={
                pendientes.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleStatusChange(pendientes[0].id, 'en_curso')}
                  >
                    <Play aria-hidden="true" />
                    <span>{terminologiaAtencion.iniciarAtencionLabel}</span>
                  </Button>
                ) : (
                  <Button type="button" size="sm" onClick={() => setIsWalkInOpen(true)}>
                    <Plus aria-hidden="true" />
                    <span>Añadir Walk-in</span>
                  </Button>
                )
              }
            />
          </section>
        )}

        {/* 2. Luego: siguientes turnos */}
        {pendientes.length > 0 && (
          <section className="space-y-3" aria-label="Siguientes turnos">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Siguientes turnos</h2>
              <span className="text-xs text-muted-foreground tabular">
                {pendientes.length} pendiente{pendientes.length !== 1 ? 's' : ''}
              </span>
            </div>

            {enSilla && (
              <Alert variant="info">{terminologiaAtencion.reglaUnSoloEnAtencion}</Alert>
            )}

            <Card className="divide-y divide-border overflow-visible">
              {pendientes.map((cita, idx) => {
                const precio = Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0);
                const esSiguiente = idx === 0 && !enSilla;
                const bloqueadoPorAtencionEnCurso = Boolean(enSilla);
                return (
                  <div
                    key={cita.id}
                    className="relative p-3.5 sm:px-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="text-sm font-medium text-muted-foreground tabular w-12 shrink-0">
                        {format(new Date(cita.inicioEstimado), 'HH:mm')}
                      </span>
                      {mostrarCarnetSalud && cita.pacienteId && (
                        <PacienteAvatarAuth
                          pacienteId={cita.pacienteId}
                          nombre={cita.pacienteNombre ?? undefined}
                          size="sm"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {cita.clienteNombre}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {cita.comboNombre || cita.servicioNombre}
                          {cita.servicioDuracion ? ` · ${cita.servicioDuracion} min` : ''}
                          {cita.pacienteNombre ? ` · ${cita.pacienteNombre}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="hidden sm:flex flex-col items-end gap-0.5">
                        <span className="text-sm font-semibold text-foreground tabular">
                          ${precio.toFixed(2)}
                        </span>
                        <Badge variant={esSiguiente ? 'primary' : 'warning'}>
                          {esSiguiente ? 'Siguiente' : 'En espera'}
                        </Badge>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={bloqueadoPorAtencionEnCurso}
                        onClick={() => handleStatusChange(cita.id, 'en_curso')}
                        aria-label={`${terminologiaAtencion.iniciarAtencionLabel} (${cita.clienteNombre})`}
                        title={
                          bloqueadoPorAtencionEnCurso
                            ? terminologiaAtencion.reglaUnSoloEnAtencion
                            : terminologiaAtencion.iniciarAtencionLabel
                        }
                      >
                        <Play aria-hidden="true" />
                      </Button>

                      {mostrarCarnetSalud && cita.pacienteId && (
                        <Link
                          href={`/${tenantSlug}/admin/pacientes/${cita.pacienteId}`}
                          className={buttonVariants({ variant: 'outline', size: 'icon' })}
                          aria-label={`Ver ficha de ${cita.pacienteNombre || 'mascota'}`}
                          title="Ver ficha y carnet"
                        >
                          <PawPrint aria-hidden="true" />
                        </Link>
                      )}

                      <div className="relative">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            setMenuAbierto(menuAbierto === cita.id ? null : cita.id)
                          }
                          aria-label="Opciones"
                          title="Opciones"
                          aria-expanded={menuAbierto === cita.id}
                        >
                          <MoreVertical aria-hidden="true" />
                        </Button>

                        {menuAbierto === cita.id && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setMenuAbierto(null)}
                            />
                            <div className="absolute right-0 top-12 z-50 bg-popover text-popover-foreground border border-border rounded-xl shadow-lg p-1.5 w-48 animate-in fade-in zoom-in-95">
                              {puedeConsultar && cita.pacienteId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuAbierto(null);
                                    setCitaParaConsulta(cita);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 min-h-11 text-xs font-medium rounded-lg text-foreground hover:bg-surface-hover transition-colors text-left cursor-pointer"
                                >
                                  <Stethoscope size={14} aria-hidden="true" />
                                  <span>{cita.tieneConsulta ? 'Añadir nota' : 'Registrar consulta'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleStatusChange(cita.id, 'ausente_strike')}
                                className="w-full flex items-center gap-2 px-3 min-h-11 text-xs font-medium rounded-lg text-destructive hover:bg-destructive-soft transition-colors text-left cursor-pointer"
                              >
                                <AlertTriangle size={14} aria-hidden="true" />
                                <span>Marcar Ausente</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuAbierto(null);
                                  setCitaACancelar(cita);
                                }}
                                className="w-full flex items-center gap-2 px-3 min-h-11 text-xs font-medium rounded-lg text-muted-foreground hover:bg-surface-hover hover:text-foreground transition-colors text-left cursor-pointer"
                              >
                                <XCircle size={14} aria-hidden="true" />
                                <span>Cancelar</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>
        )}

        {/* 3. Cifras abajo: Resumen del día */}
        <section className="space-y-3" aria-label="Resumen del día">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Resumen del día</h2>
            <span className="text-xs text-muted-foreground capitalize">
              {format(ahora, 'EEE d MMM', { locale: es })}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Atendidos"
              value={desempeno?.totalCitas ?? 0}
              hint={`de ${citasActivas.length} citas`}
              icon={<IndustryIcon />}
            />
            <StatCard
              label="Comisión"
              value={`$${(desempeno?.comisionTotal ?? 0).toFixed(2)}`}
              icon={<DollarSign />}
            />
            <StatCard
              label="Propinas"
              value={`$${(desempeno?.propinaTotal ?? 0).toFixed(2)}`}
              icon={<HandCoins />}
            />
            <StatCard
              label="Tiempo promedio"
              value={tiempoPromedioMin > 0 ? `${tiempoPromedioMin} min` : '—'}
              icon={<Timer />}
            />
          </div>
        </section>

        {/* 4. Completados de hoy: tabla responsiva con tarjetas en móvil */}
        {completadas.length > 0 && (
          <section className="space-y-3" aria-label="Completados de hoy">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {terminologiaServicio}s de hoy (Historial)
              </h2>
              <span className="text-xs text-muted-foreground tabular">
                {completadas.length}
              </span>
            </div>

            <Table mobileCards>
              <TableHeader>
                <TableRow>
                  <TableHead>{terminologiaCliente}</TableHead>
                  <TableHead>{terminologiaServicio}</TableHead>
                  <TableHead>Hora</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {completadas.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell label={terminologiaCliente} className="font-medium">
                      {c.clienteNombre}
                    </TableCell>
                    <TableCell label={terminologiaServicio} className="text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span>
                          {c.comboNombre || c.servicioNombre}
                          {c.pacienteNombre ? ` · ${c.pacienteNombre}` : ''}
                        </span>
                        {mostrarCarnetSalud && c.pacienteId && (
                          <Link
                            href={`/${tenantSlug}/admin/pacientes/${c.pacienteId}`}
                            className="text-xs font-medium text-primary hover:underline shrink-0"
                            aria-label={`Ver ficha de ${c.pacienteNombre || 'mascota'}`}
                          >
                            Ver ficha
                          </Link>
                        )}
                        {puedeConsultar && c.pacienteId && (
                          <button
                            type="button"
                            onClick={() => setCitaParaConsulta(c)}
                            className="min-h-11 text-xs font-medium text-primary hover:underline shrink-0 cursor-pointer"
                          >
                            {c.tieneConsulta ? 'Añadir nota' : 'Registrar consulta'}
                          </button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell label="Hora" className="tabular whitespace-nowrap">
                      {format(new Date(c.inicioEstimado), 'HH:mm')}
                    </TableCell>
                    <TableCell label="Total" className="md:text-right font-semibold tabular whitespace-nowrap">
                      ${Number(c.comboPrecio ?? c.servicioPrecio ?? 0).toFixed(2)}
                    </TableCell>
                    <TableCell label="Estado" className="md:text-right whitespace-nowrap">
                      <Badge variant="success" dot>
                        Pagado
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
      </main>
        </>
      )}

      {/* Modal de Registro Rápido Walk-in (bloqueado a mi propio usuario) */}
      {isWalkInOpen && (
        <QuickWalkInModal
          onClose={() => setIsWalkInOpen(false)}
          onSuccess={loadData}
          empleados={[{ id: currentUser.id, nombreCompleto: currentUser.nombreCompleto }]}
          initialDate={new Date()}
        />
      )}

      {citaParaConsulta?.pacienteId && (
        <ConsultaDialog
          pacienteId={citaParaConsulta.pacienteId}
          pacienteNombre={citaParaConsulta.pacienteNombre || 'la mascota'}
          citaId={citaParaConsulta.id}
          yaRegistrada={citaParaConsulta.tieneConsulta}
          onClose={() => setCitaParaConsulta(null)}
          onCreated={loadData}
        />
      )}

      {/* Modal de Cobro */}
      <CobrarCitaModal
        cita={citaParaCobrar}
        citasDelGrupo={
          citaParaCobrar?.grupoReservaId
            ? citas.filter((c) => c.grupoReservaId === citaParaCobrar.grupoReservaId)
            : undefined
        }
        isOpen={!!citaParaCobrar}
        onClose={() => setCitaParaCobrar(null)}
        onSuccess={loadData}
      />

      {/* Modal de Desempeño histórico (30 días) */}
      <MiDesempenoModal
        isOpen={isMiDesempenoOpen}
        onClose={() => setIsMiDesempenoOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(citaACancelar)}
        onOpenChange={(open) => {
          if (!open) setCitaACancelar(null);
        }}
        title="¿Cancelar esta cita?"
        description={
          citaACancelar
            ? `Se cancelará la cita de ${citaACancelar.clienteNombre} (${citaACancelar.comboNombre || citaACancelar.servicioNombre}) de las ${format(new Date(citaACancelar.inicioEstimado), 'HH:mm')}.`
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
            await handleStatusChange(citaACancelar.id, 'cancelada');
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
