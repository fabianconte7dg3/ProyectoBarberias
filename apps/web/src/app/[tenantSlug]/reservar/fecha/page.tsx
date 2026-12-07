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
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { format, parse } from 'date-fns';
import { reservaFechaHoraSchema } from '@/lib/types';
import { fetchPublic, API_URL } from '@/lib/api';
import { calcularSlotsDisponibles, DisponibilidadDia } from '@/lib/disponibilidad';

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
  const itemNombre = useBookingStore((state) => state.itemNombre);
  const itemPrecio = useBookingStore((state) => state.itemPrecio);
  const empleadoNombre = useBookingStore((state) => state.empleadoNombre);

  const [eleccionLocal, setEleccionLocal] = useState<{ fecha: string; hora?: string } | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);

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
    if (!selectedDate) return;
    setLoadingSlots(true);
    try {
      if (empleadoIdStore) {
        const disp = await fetchPublic<DisponibilidadDia>(
          `/horarios/disponibilidad?empleadoId=${empleadoIdStore}&fecha=${selectedDate}`,
        );
        setSlots(calcularSlotsDisponibles(selectedDate, duracionMinutos, disp));
      } else {
        const staffData = await fetchPublic<Array<{ id: string; rol: string }>>(
          `/auth/staff/${tenantSlug}`,
        );
        const empleados = (staffData || []).filter(
          (s) => s.rol === 'empleado' || s.rol === 'admin',
        );
        const disponibilidades = await Promise.all(
          empleados.map((e) =>
            fetchPublic<DisponibilidadDia>(
              `/horarios/disponibilidad?empleadoId=${e.id}&fecha=${selectedDate}`,
            ),
          ),
        );
        const union = new Set<string>();
        disponibilidades.forEach((d) =>
          calcularSlotsDisponibles(selectedDate, duracionMinutos, d).forEach((s) => union.add(s)),
        );
        setSlots(Array.from(union).sort());
      }
    } catch (err) {
      console.error('Error cargando disponibilidad:', err);
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedDate, empleadoIdStore, duracionMinutos, tenantSlug]);

  useEffect(() => {
    void (async () => {
      await cargarSlots();
    })();
  }, [cargarSlots]);

  // Calendario en tiempo real vía SSE
  useEffect(() => {
    eventSourcesRef.current.forEach((es) => es.close());
    eventSourcesRef.current = [];

    if (!selectedDate) return;

    let cancelado = false;

    async function conectar() {
      let empleadoIds: string[] = [];
      if (empleadoIdStore) {
        empleadoIds = [empleadoIdStore];
      } else {
        try {
          const staffData = await fetchPublic<Array<{ id: string; rol: string }>>(
            `/auth/staff/${tenantSlug}`,
          );
          empleadoIds = (staffData || [])
            .filter((s) => s.rol === 'empleado' || s.rol === 'admin')
            .map((s) => s.id);
        } catch {
          return;
        }
      }

      if (cancelado) return;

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
  }, [selectedDate, empleadoIdStore, tenantSlug]);

  const handleDateSelect = (date: string) => {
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

  if (!isHydrated || (!servicioId && !comboId)) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center text-xs font-medium text-muted-foreground">
        Cargando...
      </div>
    );
  }

  const formattedSelectedTime = selectedTime
    ? format(parse(selectedTime, 'HH:mm', new Date()), 'hh:mm a')
    : null;

  const mobileSummary = formattedSelectedTime ? (
    <div>
      <p className="text-xs text-muted-foreground truncate">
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
      <p className="text-xs text-muted-foreground truncate">
        {itemNombre || tenant.terminologiaServicio}
      </p>
      <p className="text-xs font-semibold text-primary truncate">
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
