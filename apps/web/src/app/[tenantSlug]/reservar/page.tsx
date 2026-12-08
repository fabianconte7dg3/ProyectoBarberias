'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ServiceSelection } from '@/components/booking/ServiceSelection';
import { BarberSelection } from '@/components/booking/BarberSelection';
import { BarberProfileCard } from '@/components/booking/BarberProfileCard';
import { BookingSidebarSummary } from '@/components/booking/BookingSidebarSummary';
import { BottomAction } from '@/components/ui/BottomAction';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Servicio, Empleado, ComboPublico, reservaSeleccionSchema } from '@/lib/types';
import { ArrowRight, CalendarOff } from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { useBookingStore } from '@/lib/store';
import { useHydration } from '@/hooks/useHydration';
import { fetchPublic } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { useTenant } from '@/lib/tenant-context';
import { cn } from '@/lib/utils';

type SeleccionReserva = {
  servicioId?: string;
  comboId?: string;
  empleadoId?: string | null;
};

export default function ReservarPage() {
  const router = useRouter();
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const tenant = useTenant();
  const isHydrated = useHydration();
  const professionalRef = useRef<HTMLDivElement>(null);

  // Estado global
  const servicioIdStore = useBookingStore((state) => state.servicioId);
  const comboIdStore = useBookingStore((state) => state.comboId);
  const empleadoIdStore = useBookingStore((state) => state.empleadoId);
  const setServicioYEmpleado = useBookingStore((state) => state.setServicioYEmpleado);
  const setComboYEmpleado = useBookingStore((state) => state.setComboYEmpleado);
  const clearEmpleado = useBookingStore((state) => state.clearEmpleado);

  // Datos reales de la API
  const [serviciosList, setServiciosList] = useState<Servicio[]>([]);
  const [combosList, setCombosList] = useState<ComboPublico[]>([]);
  const [empleadosList, setEmpleadosList] = useState<Empleado[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selección de esta pantalla. `null` = el usuario todavía no tocó nada, así que
  // lo que manda es lo que haya en el store (una reserva a medio hacer que vuelve
  // desde el paso 2, por ejemplo).
  const [seleccionLocal, setSeleccionLocal] = useState<SeleccionReserva | null>(null);

  // Cargar Servicios, Combos y Empleados en vivo desde el Backend
  const loadPublicCatalog = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const [serviciosData, combosData, staffData] = await Promise.all([
        fetchPublic<Servicio[]>(`/servicios/publico/${tenantSlug}`),
        fetchPublic<ComboPublico[]>(`/combos/publico/${tenantSlug}`),
        fetchPublic<
          Array<{ id: string; nombreCompleto: string; rol: string; recibeReservas?: boolean }>
        >(`/auth/staff/${tenantSlug}`),
      ]);

      setServiciosList(serviciosData || []);
      setCombosList(combosData || []);

      const empleadosMapped: Empleado[] = (staffData || [])
        .filter(
          (s) =>
            (s.rol === 'empleado' || s.rol === 'admin') &&
            s.recibeReservas !== false,
        )
        .map((s) => ({
          id: s.id,
          nombre: s.nombreCompleto,
          fotoUrl: null,
        }));

      setEmpleadosList(empleadosMapped);
    } catch (err) {
      console.error('Error cargando catálogo público del negocio:', err);
      setLoadError(
        mensajeDeError(err) || 'No se pudo cargar el catálogo de reservas. Intenta nuevamente.',
      );
    } finally {
      setLoadingData(false);
    }
  }, [tenantSlug]);

  useEffect(() => {
    void (async () => {
      await loadPublicCatalog();
    })();
  }, [loadPublicCatalog]);

  useEffect(() => {
    if (!isHydrated || loadingData || loadError) return;
    if (empleadoIdStore && !empleadosList.some((e) => e.id === empleadoIdStore)) {
      clearEmpleado();
    }
  }, [isHydrated, loadingData, loadError, empleadoIdStore, empleadosList, clearEmpleado]);

  const empleadoUnicoId = empleadosList.length === 1 ? empleadosList[0].id : undefined;

  const seleccionDelStore: SeleccionReserva = {
    servicioId: serviciosList.some((s) => s.id === servicioIdStore) ? servicioIdStore : undefined,
    comboId: combosList.some((c) => c.id === comboIdStore) ? comboIdStore : undefined,
    empleadoId:
      empleadosList.length <= 1
        ? undefined
        : empleadoIdStore === null
        ? null
        : empleadosList.some((e) => e.id === empleadoIdStore)
        ? empleadoIdStore
        : undefined,
  };
  const seleccion = seleccionLocal ?? (isHydrated ? seleccionDelStore : {});

  const servicioId = seleccion.servicioId;
  const comboId = seleccion.comboId;
  const empleadoId = empleadoUnicoId ?? seleccion.empleadoId;

  const isValid = reservaSeleccionSchema.safeParse({ servicioId, comboId, empleadoId }).success;
  const isSoloPreneur = empleadosList.length === 1;
  const hasServiceOrCombo = Boolean(servicioId || comboId);

  const guideToProfessional = () => {
    if (isSoloPreneur || empleadoId !== undefined) return;
    requestAnimationFrame(() => {
      const el = professionalRef.current;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  };

  const handleSelectServicio = (id: string) => {
    setSeleccionLocal({ servicioId: id, comboId: undefined, empleadoId });
    guideToProfessional();
  };

  const handleSelectCombo = (id: string) => {
    setSeleccionLocal({ servicioId: undefined, comboId: id, empleadoId });
    guideToProfessional();
  };

  const handleSelectEmpleado = (id: string | null) => {
    setSeleccionLocal({ servicioId, comboId, empleadoId: id });
  };

  const handleContinue = () => {
    if (!isValid || empleadoId === undefined) return;

    const empleadoNombre = empleadoId
      ? empleadosList.find((e) => e.id === empleadoId)?.nombre ?? null
      : null;

    if (comboId) {
      const combo = combosList.find((c) => c.id === comboId);
      const duracion =
        combo?.duracionAjustadaMinutos ??
        combo?.servicios.reduce((total, cs) => total + cs.servicio.duracionMinutos, 0) ??
        30;
      setComboYEmpleado(
        comboId,
        empleadoId,
        duracion,
        combo?.nombre ?? '',
        combo?.precioTotal ?? '0.00',
        empleadoNombre,
      );
    } else if (servicioId) {
      const servicio = serviciosList.find((s) => s.id === servicioId);
      setServicioYEmpleado(
        servicioId,
        empleadoId,
        servicio?.duracionMinutos ?? 30,
        servicio?.nombre ?? '',
        servicio?.precioBase ?? '0.00',
        empleadoNombre,
      );
    } else {
      return;
    }

    router.push(`/${tenantSlug}/reservar/fecha`);
  };

  if (!isHydrated || loadingData) {
    return (
      <div className="lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start">
        <div className="space-y-6">
          <div className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          </div>
          <div className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          </div>
        </div>
        <div className="hidden lg:block">
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const comboSeleccionado = comboId ? combosList.find((c) => c.id === comboId) : undefined;
  const servicioSeleccionado = servicioId ? serviciosList.find((s) => s.id === servicioId) : undefined;
  const resumenNombre = comboSeleccionado?.nombre ?? servicioSeleccionado?.nombre;
  const resumenDuracion = comboSeleccionado
    ? comboSeleccionado.duracionAjustadaMinutos ??
      comboSeleccionado.servicios.reduce((t, cs) => t + cs.servicio.duracionMinutos, 0)
    : servicioSeleccionado?.duracionMinutos;
  const resumenPrecio = comboSeleccionado?.precioTotal ?? servicioSeleccionado?.precioBase;
  const resumenEmpleadoNombre =
    empleadoId === undefined
      ? undefined
      : empleadoId
      ? empleadosList.find((e) => e.id === empleadoId)?.nombre ?? null
      : null;

  const servicioLabelLower = tenant.terminologiaServicio.toLowerCase();
  const empleadoLabelLower = tenant.terminologiaEmpleado.toLowerCase();

  if (loadError) {
    return (
      <div className="py-10 sm:py-14 flex items-center justify-center">
        <Card variant="surface" className="max-w-md w-full p-6 sm:p-8 text-center space-y-4">
          <Alert variant="destructive" title="No se pudo cargar el catálogo" className="text-left">
            {loadError}
          </Alert>
          <Button type="button" onClick={() => void loadPublicCatalog()}>
            Reintentar
          </Button>
        </Card>
      </div>
    );
  }

  if (empleadosList.length === 0) {
    const nombreNegocio = tenant.nombreComercial || tenantSlug.replace(/-/g, ' ');
    return (
      <div className="py-10 sm:py-14 flex items-center justify-center">
        <Card variant="surface" className="max-w-md w-full p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto size-14 rounded-full bg-surface-hover border border-border flex items-center justify-center text-muted-foreground">
            <CalendarOff className="size-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-foreground">
              Sin {empleadoLabelLower}s disponibles en línea
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Por el momento {nombreNegocio} no tiene {empleadoLabelLower}s habilitados para recibir
              reservas en línea. Contáctanos directamente para agendar tu visita.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  const missingHint = !hasServiceOrCombo
    ? `Elige primero tu ${servicioLabelLower}`
    : empleadoId === undefined
    ? `Ahora elige tu ${empleadoLabelLower}`
    : undefined;

  const mobileSummary = !hasServiceOrCombo ? (
    <div>
      <p className="text-xs font-medium text-muted-foreground leading-snug">
        Elige tu {servicioLabelLower}
      </p>
      <p className="text-sm font-semibold text-foreground">Paso 1 de 3</p>
    </div>
  ) : empleadoId === undefined ? (
    <div>
      <p className="text-xs text-muted-foreground leading-snug break-words">
        {resumenNombre} · ${Number(resumenPrecio ?? 0).toFixed(2)}
      </p>
      <p className="text-xs font-semibold text-primary leading-snug">
        Ahora elige tu {empleadoLabelLower}
      </p>
    </div>
  ) : (
    <div>
      <p className="text-xs text-muted-foreground leading-snug break-words">
        {resumenNombre} · {resumenEmpleadoNombre ?? 'Cualquiera'}
      </p>
      <p className="text-sm font-bold text-foreground tabular">
        ${Number(resumenPrecio ?? 0).toFixed(2)}{' '}
        <span className="text-xs font-normal text-muted-foreground">
          · {resumenDuracion ?? 30} min
        </span>
      </p>
    </div>
  );

  return (
    <>
      <div className="lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start">
        <div className="min-w-0 space-y-7">
          <ServiceSelection
            servicios={serviciosList}
            combos={combosList}
            selectedServicioId={servicioId}
            selectedComboId={comboId}
            onSelectServicio={handleSelectServicio}
            onSelectCombo={handleSelectCombo}
          />

          <div
            ref={professionalRef}
            className={cn(
              'transition-opacity duration-200',
              hasServiceOrCombo ? 'opacity-100' : 'opacity-50 pointer-events-none',
            )}
          >
            {isSoloPreneur && empleadosList[0] ? (
              <BarberProfileCard empleado={empleadosList[0]} />
            ) : (
              <BarberSelection
                empleados={empleadosList}
                selectedId={empleadoId}
                onSelect={handleSelectEmpleado}
                requiresSelection={hasServiceOrCombo && empleadoId === undefined}
                lockedHint={
                  !hasServiceOrCombo ? `Elige primero tu ${servicioLabelLower}` : undefined
                }
              />
            )}
          </div>
        </div>

        <aside className="hidden lg:block lg:sticky lg:top-6">
          <BookingSidebarSummary
            servicioNombre={resumenNombre}
            duracionMinutos={resumenDuracion}
            precio={resumenPrecio}
            empleadoNombre={resumenEmpleadoNombre}
            actionLabel="Continuar a fecha y hora"
            actionDisabled={!isValid}
            actionHint={missingHint}
            onAction={handleContinue}
          />
        </aside>
      </div>

      <div className="lg:hidden">
        <BottomAction disabled={!isValid} onClick={handleContinue} summary={mobileSummary}>
          <span>Fecha y hora</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </BottomAction>
      </div>
    </>
  );
}
