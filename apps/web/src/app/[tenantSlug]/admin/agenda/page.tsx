'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { format } from 'date-fns';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useTenant } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { getTerminologiaAtencion, tieneCarnetSalud } from '@/lib/industrias';
import { AgendaHoyMovil } from '@/components/admin/AgendaHoyMovil';
import { DateNavigator } from '@/components/admin/DateNavigator';
import { TimelineGrid } from '@/components/admin/TimelineGrid';
import { ListaTurnosView } from '@/components/admin/ListaTurnosView';
import { CitaAgenda } from '@/components/admin/CitaCard';
import { QuickWalkInModal } from '@/components/admin/QuickWalkInModal';
import { CobrarCitaModal } from '@/components/admin/CobrarCitaModal';
import { ConsultaDialog } from '@/components/clinica/ConsultaDialog';
import { MiDesempenoModal } from '@/components/admin/MiDesempenoModal';
import { VentaMostradorModal } from '@/components/admin/VentaMostradorModal';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { LayoutGrid, List, Plus, Award, ShoppingBag } from 'lucide-react';

interface Empleado {
  id: string;
  nombreCompleto: string;
  rol: string;
}

function AdminAgendaContent() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const toast = useToast();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const { industria } = useTenant();
  const terminologiaAtencion = getTerminologiaAtencion(industria);
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  const isMobile = useIsMobile();

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [citas, setCitas] = useState<CitaAgenda[]>([]);
  const [loading, setLoading] = useState(true);
  const [isWalkInOpen, setIsWalkInOpen] = useState(false);
  const [citaParaCobrar, setCitaParaCobrar] = useState<CitaAgenda | null>(null);
  const [citaParaConsulta, setCitaParaConsulta] = useState<CitaAgenda | null>(null);
  const esSoporte = useAdminStore((s) => Boolean(s.impersonation?.active));
  const puedeConsultar =
    tieneCarnetSalud(industria) &&
    !esSoporte &&
    (currentUser?.rol === 'admin' || currentUser?.rol === 'empleado');
  const [isMiDesempenoOpen, setIsMiDesempenoOpen] = useState(false);
  const [isVentaMostradorOpen, setIsVentaMostradorOpen] = useState(false);

  // Filtros de visualización para la agenda
  const [empleadoFiltroId, setEmpleadoFiltroId] = useState<string>('todos');
  const [vistaManual, setVistaManual] = useState<'parrilla' | 'lista' | null>(null);

  // Detección de Solo-preneur (1 solo profesional activo con rol admin/empleado)
  const activeBarbers = empleados.filter((b) => b.rol === 'empleado' || b.rol === 'admin');
  const isSoloPreneur = activeBarbers.length === 1;

  // Móvil y solo-preneur muestran lista cronológica por defecto; escritorio muestra parrilla
  const tipoVistaGrid = vistaManual ?? (isMobile || isSoloPreneur ? 'lista' : 'parrilla');

  // 1. Cargar lista de empleados
  useEffect(() => {
    if (!canRender) return;
    async function loadEmpleados() {
      try {
        const data = await fetchApi<Empleado[]>(`/auth/staff/${tenantSlug}`);
        setEmpleados(data || []);
      } catch (err) {
        console.error('Error cargando empleados:', err);
      }
    }
    loadEmpleados();
  }, [canRender, tenantSlug]);

  // 2. Cargar citas con soporte de Polling de 30s + Page Visibility API
  const loadCitas = useCallback(async () => {
    try {
      const fechaStr = format(selectedDate, 'yyyy-MM-dd');
      const data = await fetchApi<CitaAgenda[]>(`/citas?fecha=${fechaStr}`);
      setCitas(data);
    } catch (err) {
      console.error('Error cargando citas de agenda:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    if (!canRender) return;
    void (async () => {
      await loadCitas();
    })();

    // Auto-polling cada 30s sólo si la pestaña está visible (Page Visibility API)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadCitas();
      }
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadCitas();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [canRender, loadCitas]);

  // 3. Cambiar estado de cita con Optimistic UI + Rollback
  const handleStatusChange = async (citaId: string, nuevoEstado: CitaAgenda['estado']) => {
    const estadoAnterior = citas.find((c) => c.id === citaId)?.estado;
    if (!estadoAnterior) return;

    setCitas((prev) =>
      prev.map((c) => (c.id === citaId ? { ...c, estado: nuevoEstado } : c)),
    );

    try {
      await fetchApi(`/citas/${citaId}/estado`, {
        method: 'PATCH',
        body: JSON.stringify({ estado: nuevoEstado }),
      });
    } catch (err) {
      console.error('Error al cambiar estado de cita:', err);
      toast.error(
        'No se pudo actualizar la cita',
        mensajeDeError(err) || 'Inténtalo nuevamente.',
      );

      // Rollback visual si el backend falla o rechaza la acción
      setCitas((prev) =>
        prev.map((c) => (c.id === citaId ? { ...c, estado: estadoAnterior } : c)),
      );
    }
  };

  if (!canRender || !currentUser || loading) {
    return (
      <div className="min-h-screen flex flex-col bg-background text-foreground p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-2">
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="flex-1 min-h-[420px] w-full rounded-xl" />
      </div>
    );
  }

  // Filtrar columnas y citas por profesional seleccionado (si no es solo-preneur)
  const empleadoActivoExiste =
    empleadoFiltroId !== 'todos' && empleados.some((e) => e.id === empleadoFiltroId);
  const filtroEfectivo = !isSoloPreneur && empleadoActivoExiste ? empleadoFiltroId : 'todos';

  const empleadosFiltrados =
    filtroEfectivo === 'todos'
      ? empleados
      : empleados.filter((b) => b.id === filtroEfectivo);

  const citasFiltradas =
    filtroEfectivo === 'todos'
      ? citas
      : citas.filter((c) => c.empleadoId === filtroEfectivo);

  // Totales del día para la cabecera
  const totalEstimado = citasFiltradas
    .filter((c) => c.estado !== 'cancelada' && c.estado !== 'ausente_strike')
    .reduce((acc, c) => acc + Number(c.comboPrecio ?? c.servicioPrecio ?? 0), 0);

  const proximaCita = [...citasFiltradas]
    .filter((c) => c.estado === 'programada' || c.estado === 'en_curso')
    .sort((a, b) => new Date(a.inicioEstimado).getTime() - new Date(b.inicioEstimado).getTime())[0];

  const horaProximaFormateada = proximaCita
    ? format(new Date(proximaCita.inicioEstimado), 'HH:mm')
    : '';

  return (
    <div className="min-h-screen min-w-0 flex flex-col bg-background text-foreground">
      {isMobile ? (
        <AgendaHoyMovil
          citas={citas}
          currentUserId={currentUser.id}
          currentUserRole={currentUser.rol}
          onStatusChange={handleStatusChange}
          onCobrarClick={(cita) => setCitaParaCobrar(cita)}
          onConsultaClick={puedeConsultar ? setCitaParaConsulta : undefined}
          onOpenWalkIn={() => setIsWalkInOpen(true)}
          showEmpleado={empleados.length > 1 && currentUser.rol !== 'empleado'}
        />
      ) : (
        <>
          {/* Cabecera principal limpia y sobria */}
      <header className="border-b border-border bg-background px-4 py-3.5 sm:px-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-3">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground">
              Agenda
            </h1>
            <p className="text-[13px] text-muted-foreground tabular truncate">
              {citasFiltradas.length === 0 ? (
                'Sin citas para esta fecha'
              ) : (
                <>
                  {citasFiltradas.length}{' '}
                  {citasFiltradas.length === 1 ? 'cita' : 'citas'} · $
                  {totalEstimado.toFixed(2)} estimados
                  {proximaCita && (
                    <span className="hidden xl:inline">
                      {' '}
                      · Próxima {horaProximaFormateada} ({proximaCita.clienteNombre})
                    </span>
                  )}
                </>
              )}
            </p>
          </div>

          {/* CTA principal visible arriba en móvil */}
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setIsWalkInOpen(true)}
            className="lg:hidden shrink-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Nueva cita</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateNavigator selectedDate={selectedDate} onDateChange={setSelectedDate} />

          <Tabs
            value={tipoVistaGrid}
            onValueChange={(value) => setVistaManual(value as 'parrilla' | 'lista')}
            className="gap-0"
          >
            <TabsList variant="segmented" aria-label="Tipo de vista">
              <TabsTrigger value="parrilla">
                <LayoutGrid className="size-3.5" aria-hidden="true" />
                <span>Parrilla</span>
              </TabsTrigger>
              <TabsTrigger value="lista">
                <List className="size-3.5" aria-hidden="true" />
                <span>Lista</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsMiDesempenoOpen(true)}
            title="Ver mis comisiones e ingresos"
          >
            <Award className="size-4 text-outline" aria-hidden="true" />
            <span>Mi desempeño</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsVentaMostradorOpen(true)}
            title="Venta rápida de productos de mostrador"
          >
            <ShoppingBag className="size-4 text-outline" aria-hidden="true" />
            <span>Venta mostrador</span>
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setIsWalkInOpen(true)}
            className="hidden lg:inline-flex"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Nueva cita</span>
          </Button>
        </div>
      </header>

      {/* Barra secundaria: filtro de equipo y leyenda de estados */}
      <div className="border-b border-border bg-background px-4 py-2 sm:px-6 flex flex-wrap items-center justify-between gap-2.5">
        {!isSoloPreneur && empleados.length > 0 ? (
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0"
            role="group"
            aria-label="Filtrar por profesional"
          >
            <button
              type="button"
              onClick={() => setEmpleadoFiltroId('todos')}
              aria-pressed={filtroEfectivo === 'todos'}
              className={cn(
                'min-h-9 sm:min-h-7 px-3 rounded-full border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                filtroEfectivo === 'todos'
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
              )}
            >
              Todo el equipo ({empleados.length})
            </button>
            {empleados.map((emp) => {
              const active = filtroEfectivo === emp.id;
              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setEmpleadoFiltroId(emp.id)}
                  aria-pressed={active}
                  className={cn(
                    'min-h-9 sm:min-h-7 px-3 rounded-full border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                    active
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
                  )}
                >
                  {emp.nombreCompleto}
                  {emp.id === currentUser.id ? ' (Tú)' : ''}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">Mi agenda</span>
        )}

        <div className="hidden md:flex items-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
            {terminologiaAtencion.enCursoLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
            Completada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
            En espera
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
            Ausente
          </span>
        </div>
      </div>

      {/* Vista principal (Parrilla por columnas o Lista cronológica) */}
      <main className="flex-1 min-w-0 flex flex-col">
        {tipoVistaGrid === 'parrilla' ? (
          <TimelineGrid
            empleados={empleadosFiltrados}
            citas={citasFiltradas}
            selectedDate={selectedDate}
            currentUserId={currentUser.id}
            currentUserRole={currentUser.rol}
            onStatusChange={handleStatusChange}
            onCobrarClick={(cita) => setCitaParaCobrar(cita)}
            onConsultaClick={puedeConsultar ? setCitaParaConsulta : undefined}
          />
        ) : (
          <ListaTurnosView
            citas={citasFiltradas}
            currentUserId={currentUser.id}
            currentUserRole={currentUser.rol}
            onStatusChange={handleStatusChange}
            onCobrarClick={(cita) => setCitaParaCobrar(cita)}
            onConsultaClick={puedeConsultar ? setCitaParaConsulta : undefined}
          />
        )}
      </main>
        </>
      )}

      {/* Modal de Registro Rápido Walk-in */}
      {isWalkInOpen && (
        <QuickWalkInModal
          onClose={() => setIsWalkInOpen(false)}
          onSuccess={loadCitas}
          empleados={empleados}
          initialDate={selectedDate}
        />
      )}

      {citaParaConsulta?.pacienteId && (
        <ConsultaDialog
          pacienteId={citaParaConsulta.pacienteId}
          pacienteNombre={citaParaConsulta.pacienteNombre || 'la mascota'}
          citaId={citaParaConsulta.id}
          yaRegistrada={citaParaConsulta.tieneConsulta}
          onClose={() => setCitaParaConsulta(null)}
          onCreated={loadCitas}
        />
      )}

      {/* Modal de Cobro de Citas */}
      <CobrarCitaModal
        cita={citaParaCobrar}
        citasDelGrupo={
          citaParaCobrar?.grupoReservaId
            ? citas.filter((c) => c.grupoReservaId === citaParaCobrar.grupoReservaId)
            : undefined
        }
        isOpen={!!citaParaCobrar}
        onClose={() => setCitaParaCobrar(null)}
        onSuccess={loadCitas}
      />

      {/* Modal de Desempeño y Comisiones del Empleado */}
      <MiDesempenoModal
        isOpen={isMiDesempenoOpen}
        onClose={() => setIsMiDesempenoOpen(false)}
      />

      {/* Modal de Venta Mostrador (POS Productos) */}
      <VentaMostradorModal
        isOpen={isVentaMostradorOpen}
        onClose={() => setIsVentaMostradorOpen(false)}
        onSuccess={loadCitas}
      />
    </div>
  );
}

export default function AdminAgendaPage() {
  return (
    <ToastProvider>
      <AdminAgendaContent />
    </ToastProvider>
  );
}
