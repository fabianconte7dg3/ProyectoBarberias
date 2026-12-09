'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useBookingStore } from '@/lib/store';
import { useHydration } from '@/hooks/useHydration';
import { useTenant } from '@/lib/tenant-context';
import { DaySelector } from '@/components/booking/DaySelector';
import { TimeSlotGrid } from '@/components/booking/TimeSlotGrid';
import { BookingSidebarSummary } from '@/components/booking/BookingSidebarSummary';
import { BottomAction } from '@/components/ui/BottomAction';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ArrowLeft, ArrowRight, CalendarOff } from 'lucide-react';
import { format, parse } from 'date-fns';
import { reservaFechaHoraSchema } from '@/lib/types';
import { fetchPublic, API_URL } from '@/lib/api';
import { formatInTimeZone } from 'date-fns-tz';
import {
  calcularSlotsDisponibles,
  DisponibilidadDia,
  PANAMA_TIME_ZONE,
} from '@/lib/disponibilidad';

export default function FechaPage() {
  const router = useRouter();
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const tenant = useTenant();
  const isHydrated = useHydration();

  // Estado Global
  const servicioId = useBookingStore((state) => state.servicioId);
  const comboId = useBookingStore((state) => state.comboId);
  const empleadoIdStore = useBookingStore((state) => state.empleadoId);
  const duracionMinutos = useBookingStore((state) => state.duracionMinutos) || 30;
  const fechaStore = useBookingStore((state) => state.fecha);
  const horaStore = useBookingStore((state) => state.hora);
  const setFechaYHora = useBookingStore((state) => state.setFechaYHora);
  const clearEmpleado = useBookingStore((state) => state.clearEmpleado);
  const itemNombre = useBookingStore((state) => state.itemNombre);
  const itemPrecio = useBookingStore((state) => state.itemPrecio);
  const empleadoNombre = useBookingStore((state) => state.empleadoNombre);

  const [eleccionLocal, setEleccionLocal] = useState<{ fecha: string; hora?: string } | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  // Por qué la lista puede venir vacía, cuando no es simplemente falta de espacio.
  const [causaSinSlots, setCausaSinSlots] = useState<'error' | 'sin_atencion' | null>(null);
  const [sinEquipoDisponible, setSinEquipoDisponible] = useState(false);
  const [profesionalDeshabilitado, setProfesionalDeshabilitado] = useState<string | null>(null);

  const eventSourcesRef = useRef<EventSource[]>([]);

  const selectedDate = eleccionLocal
    ? eleccionLocal.fecha
    : isHydrated
    ? fechaStore || format(new Date(), 'yyyy-MM-dd')
    : undefined;
  const selectedTime = eleccionLocal ? eleccionLocal.hora : isHydrated ? horaStore : undefined;

  useEffect(() => {
    if (isHydrated && !servicioId && !comboId) {
      router.replace(`/${tenantSlug}/reservar`);
    }
  }, [isHydrated, servicioId, comboId, router, tenantSlug]);

  const cargarSlots = useCallback(async () => {
    if (!selectedDate || profesionalDeshabilitado || sinEquipoDisponible) return;
    setLoadingSlots(true);
    try {
      const staffData = await fetchPublic<
        Array<{ id: string; nombreCompleto: string; rol: string; recibeReservas?: boolean }>
      >(`/auth/staff/${tenantSlug}`);
      const habilitados = (staffData || []).filter(
        (s) => (s.rol === 'empleado' || s.rol === 'admin') && s.recibeReservas !== false,
      );

      if (habilitados.length === 0) {
        if (empleadoIdStore) {
          clearEmpleado();
        }
        setSinEquipoDisponible(true);
        setSlots([]);
        return;
      }

      setSinEquipoDisponible(false);

      if (empleadoIdStore && !habilitados.some((e) => e.id === empleadoIdStore)) {
        const nombreExcluido =
          empleadoNombre ||
          staffData?.find((s) => s.id === empleadoIdStore)?.nombreCompleto ||
          tenant.terminologiaEmpleado;
        setProfesionalDeshabilitado(nombreExcluido);
        clearEmpleado();
        setSlots([]);
        return;
      }

      const empleadoIds = empleadoIdStore ? [empleadoIdStore] : habilitados.map((e) => e.id);
      const disponibilidades = await Promise.all(
        empleadoIds.map((id) =>
          fetchPublic<DisponibilidadDia>(
            `/horarios/disponibilidad?empleadoId=${id}&fecha=${selectedDate}`,
          ),
        ),
      );
      const union = new Set<string>();
      disponibilidades.forEach((d) =>
        calcularSlotsDisponibles(selectedDate, duracionMinutos, d).forEach((s) => union.add(s)),
      );
      setSlots(Array.from(union).sort());
      setCausaSinSlots(disponibilidades.every((d) => !d.disponible) ? 'sin_atencion' : null);
    } catch (err) {
      console.error('Error cargando disponibilidad:', err);
      setSlots([]);
      setCausaSinSlots('error');
    } finally {
      setLoadingSlots(false);
    }
  }, [
    selectedDate,
    empleadoIdStore,
    duracionMinutos,
    tenantSlug,
    profesionalDeshabilitado,
    sinEquipoDisponible,
    clearEmpleado,
    empleadoNombre,
    tenant.terminologiaEmpleado,
  ]);

  useEffect(() => {
    void (async () => {
      await cargarSlots();
    })();
  }, [cargarSlots]);

  // Calendario en tiempo real vía SSE
  useEffect(() => {
    eventSourcesRef.current.forEach((es) => es.close());
    eventSourcesRef.current = [];

    if (!selectedDate || profesionalDeshabilitado || sinEquipoDisponible) return;

    let cancelado = false;

    async function conectar() {
      let empleadoIds: string[] = [];
      try {
        const staffData = await fetchPublic<
          Array<{ id: string; rol: string; recibeReservas?: boolean }>
        >(`/auth/staff/${tenantSlug}`);
        const habilitados = (staffData || []).filter(
          (s) => (s.rol === 'empleado' || s.rol === 'admin') && s.recibeReservas !== false,
        );
        if (empleadoIdStore) {
          if (habilitados.some((s) => s.id === empleadoIdStore)) {
            empleadoIds = [empleadoIdStore];
          }
        } else {
          empleadoIds = habilitados.map((s) => s.id);
        }
      } catch {
        return;
      }

      if (cancelado || empleadoIds.length === 0) return;

      empleadoIds.forEach((empleadoId) => {
        const es = new EventSource(
          `${API_URL}/horarios/disponibilidad/stream?empleadoId=${empleadoId}&fecha=${selectedDate}`,
        );
        es.onmessage = () => cargarSlots();
        eventSourcesRef.current.push(es);
      });
    }

    conectar();

    return () => {
      cancelado = true;
      eventSourcesRef.current.forEach((es) => es.close());
      eventSourcesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, empleadoIdStore, tenantSlug, profesionalDeshabilitado, sinEquipoDisponible]);

  const handleDateSelect = (date: string) => {
    setSinEquipoDisponible(false);
    setEleccionLocal({ fecha: date, hora: undefined });
  };

  const handleTimeSelect = (hora: string) => {
    if (!selectedDate) return;
    setEleccionLocal({ fecha: selectedDate, hora });
  };

  const isValid = reservaFechaHoraSchema.safeParse({
    fecha: selectedDate,
    hora: selectedTime,
  }).success;

  const handleContinue = () => {
    if (!isValid || !selectedDate || !selectedTime) return;

    setFechaYHora(selectedDate, selectedTime);
    router.push(`/${tenantSlug}/reservar/confirmar`);
  };

  if (!isHydrated || ((!servicioId && !comboId) && !profesionalDeshabilitado && !sinEquipoDisponible)) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center text-xs font-medium text-muted-foreground">
        Cargando...
      </div>
    );
  }

  if (!loadingSlots && (sinEquipoDisponible || profesionalDeshabilitado)) {
    const empleadoLabelLower = tenant.terminologiaEmpleado.toLowerCase();
    return (
      <div className="py-10 sm:py-14 flex items-center justify-center">
        <Card variant="surface" className="max-w-md w-full p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto size-14 rounded-full bg-surface-hover border border-border flex items-center justify-center text-muted-foreground">
            <CalendarOff className="size-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-foreground">
              {sinEquipoDisponible
                ? `Sin ${empleadoLabelLower}s disponibles en línea`
                : `${profesionalDeshabilitado} no recibe reservas en línea`}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {sinEquipoDisponible
                ? `Por el momento no hay ${empleadoLabelLower}s habilitados para recibir citas por internet. Contáctanos directamente para agendar tu visita.`
                : `Este ${empleadoLabelLower} ya no está recibiendo reservas en línea en este momento. Elige otra opción para continuar.`}
            </p>
          </div>
          <Button
            type="button"
            onClick={() => router.replace(`/${tenantSlug}/reservar`)}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>
              {sinEquipoDisponible
                ? 'Volver al inicio de reserva'
                : `Cambiar ${empleadoLabelLower}`}
            </span>
          </Button>
        </Card>
      </div>
    );
  }

  const mensajeSinSlots =
    causaSinSlots === 'error'
      ? 'No pudimos cargar los horarios. Revisa tu conexión y vuelve a elegir el día.'
      : causaSinSlots === 'sin_atencion'
        ? empleadoNombre
          ? `${empleadoNombre} no atiende este día. Elige otra fecha.`
          : 'Este día no se atiende. Elige otra fecha.'
        : selectedDate === formatInTimeZone(new Date(), PANAMA_TIME_ZONE, 'yyyy-MM-dd')
          ? 'Hoy ya no quedan horarios, elige otro día.'
          : `Este día ya no queda espacio para tu ${tenant.terminologiaServicio.toLowerCase()}. Elige otra fecha.`;

  const formattedSelectedTime = selectedTime
    ? format(parse(selectedTime, 'HH:mm', new Date()), 'hh:mm a')
    : null;

  const mobileSummary = formattedSelectedTime ? (
    <div>
      <p className="text-xs text-muted-foreground leading-snug break-words">
        {itemNombre || tenant.terminologiaServicio} · {formattedSelectedTime}
      </p>
      <p className="text-sm font-bold text-foreground tabular">
        ${Number(itemPrecio || 0).toFixed(2)}{' '}
        <span className="text-xs font-normal text-muted-foreground">
          · {duracionMinutos} min
        </span>
      </p>
    </div>
  ) : (
    <div>
      <p className="text-xs text-muted-foreground leading-snug break-words">
        {itemNombre || tenant.terminologiaServicio}
      </p>
      <p className="text-xs font-semibold text-primary leading-snug">
        Elige un horario para continuar
      </p>
    </div>
  );

  return (
    <>
      <div className="lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start">
        <div className="min-w-0 space-y-6">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => router.back()}
            className="-ml-3 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Volver a {tenant.terminologiaServicio.toLowerCase()}</span>
          </Button>

          <DaySelector selectedDate={selectedDate} onSelect={handleDateSelect} />

          {selectedDate && (
            <TimeSlotGrid
              slots={slots}
              selectedTime={selectedTime}
              onSelect={handleTimeSelect}
              duracionMinutos={duracionMinutos}
              loading={loadingSlots}
              mensajeVacio={mensajeSinSlots}
            />
          )}
        </div>

        <aside className="hidden lg:block lg:sticky lg:top-6">
          <BookingSidebarSummary
            servicioNombre={itemNombre}
            duracionMinutos={duracionMinutos}
            precio={itemPrecio}
            empleadoNombre={empleadoNombre}
            fecha={selectedDate}
            hora={selectedTime}
            actionLabel="Confirmar fecha"
            actionDisabled={!isValid}
            actionHint={!selectedTime ? 'Elige un horario para continuar' : undefined}
            onAction={handleContinue}
          />
        </aside>
      </div>

      <div className="lg:hidden">
        <BottomAction disabled={!isValid} onClick={handleContinue} summary={mobileSummary}>
          <span>Confirmar fecha</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </BottomAction>
      </div>
    </>
  );
}
