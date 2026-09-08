'use client';

import { useEffect, useState } from 'react';
import { ServiceSelection } from '@/components/booking/ServiceSelection';
import { BarberSelection } from '@/components/booking/BarberSelection';
import { BarberProfileCard } from '@/components/booking/BarberProfileCard';
import { BookingSidebarSummary } from '@/components/booking/BookingSidebarSummary';
import { BottomAction } from '@/components/ui/BottomAction';
import { Servicio, Empleado, ComboPublico, reservaSeleccionSchema } from '@/lib/types';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { useBookingStore } from '@/lib/store';
import { useHydration } from '@/hooks/useHydration';
import { fetchPublic } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';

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
  
  // Estado global
  const servicioIdStore = useBookingStore(state => state.servicioId);
  const comboIdStore = useBookingStore(state => state.comboId);
  const empleadoIdStore = useBookingStore(state => state.empleadoId);
  const setServicioYEmpleado = useBookingStore(state => state.setServicioYEmpleado);
  const setComboYEmpleado = useBookingStore(state => state.setComboYEmpleado);

  // Datos reales de la API
  const [serviciosList, setServiciosList] = useState<Servicio[]>([]);
  const [combosList, setCombosList] = useState<ComboPublico[]>([]);
  const [empleadosList, setEmpleadosList] = useState<Empleado[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Selección de esta pantalla. `null` = el usuario todavía no tocó nada, así que
  // lo que manda es lo que haya en el store (una reserva a medio hacer que vuelve
  // desde el paso 2, por ejemplo). Se guarda como un solo objeto y no como tres
  // useState sueltos porque elegir servicio y elegir combo son mutuamente
  // excluyentes: en piezas separadas hacía falta acordarse de limpiar la otra.
  const [seleccionLocal, setSeleccionLocal] = useState<SeleccionReserva | null>(null);

  // Cargar Servicios, Combos y Empleados en vivo desde el Backend
  useEffect(() => {
    async function loadPublicCatalog() {
      setLoadingData(true);
      try {
        const [serviciosData, combosData, staffData] = await Promise.all([
          fetchPublic<Servicio[]>(`/servicios/publico/${tenantSlug}`),
          fetchPublic<ComboPublico[]>(`/combos/publico/${tenantSlug}`),
          fetchPublic<Array<{ id: string; nombreCompleto: string; rol: string }>>(`/auth/staff/${tenantSlug}`)
        ]);

        setServiciosList(serviciosData || []);
        setCombosList(combosData || []);

        // Filtrar solo los integrantes activos con rol 'empleado' o 'admin'
        const empleadosMapped: Empleado[] = (staffData || [])
          .filter(s => s.rol === 'empleado' || s.rol === 'admin')
          .map(s => ({
            id: s.id,
            nombre: s.nombreCompleto,
            fotoUrl: null,
          }));

        setEmpleadosList(empleadosMapped);
        // La autoselección del caso solo-preneur (1 solo profesional) ya no se hace
        // acá: se deriva del propio `empleadosList` más abajo, así vale igual si la
        // lista cambia por cualquier otro motivo.
      } catch (err) {
        console.error('Error cargando catálogo público de la barbería:', err);
      } finally {
        setLoadingData(false);
      }
    }

    loadPublicCatalog();
  }, [tenantSlug]);

  // Todo lo de abajo se deriva en el render en vez de sincronizarse con efectos:
  // antes eran dos useEffect que copiaban el store al estado local (y el store
  // no se puede leer antes de hidratar sin romper el HTML del servidor), lo que
  // costaba un render extra por cada uno.
  //
  //  - Sin selección local todavía: manda el store, pero solo una vez hidratado.
  //  - Con un único empleado (solo-preneur) no hay nada que elegir: se fuerza,
  //    y así el botón de continuar no queda bloqueado esperando una elección
  //    que la interfaz ni siquiera muestra.
  const empleadoUnicoId = empleadosList.length === 1 ? empleadosList[0].id : undefined;

  // El store de reserva vive en sessionStorage y NO está particionado por tenant: si
  // alguien mira la reserva de un negocio y después abre la de otro, arrastra el
  // servicio y el empleado del primero. Antes eso dejaba el botón "Continuar"
  // habilitado con un servicioId de otro negocio, y el error recién aparecía al final
  // del wizard, cuando el backend no encontraba ese servicio bajo el tenant actual.
  // Se acepta del store únicamente lo que exista en el catálogo ya cargado.
  const seleccionDelStore: SeleccionReserva = {
    servicioId: serviciosList.some((s) => s.id === servicioIdStore) ? servicioIdStore : undefined,
    comboId: combosList.some((c) => c.id === comboIdStore) ? comboIdStore : undefined,
    // `null` es la opción "Cualquiera", válida en cualquier negocio.
    empleadoId:
      empleadosList.length <= 1 ? undefined
      : empleadoIdStore === null ? null
      : empleadosList.some((e) => e.id === empleadoIdStore) ? empleadoIdStore
      : undefined,
  };
  const seleccion = seleccionLocal ?? (isHydrated ? seleccionDelStore : {});

  const servicioId = seleccion.servicioId;
  const comboId = seleccion.comboId;
  const empleadoId = empleadoUnicoId ?? seleccion.empleadoId;

  // Zod Validation (Estado derivado sincrónico)
  const isValid = reservaSeleccionSchema.safeParse({ servicioId, comboId, empleadoId }).success;

  const handleSelectServicio = (id: string) => {
    setSeleccionLocal({ servicioId: id, comboId: undefined, empleadoId });
  };

  const handleSelectCombo = (id: string) => {
    setSeleccionLocal({ servicioId: undefined, comboId: id, empleadoId });
  };

  const handleSelectEmpleado = (id: string | null) => {
    setSeleccionLocal({ servicioId, comboId, empleadoId: id });
  };

  const handleContinue = () => {
    if (!isValid || empleadoId === undefined) return;

    // Nombre del empleado elegido (null si es "Cualquiera") — se persiste junto
    // al id para que el resumen de confirmación pueda mostrarlo real, sin
    // esperar a que el backend confirme la asignación.
    const empleadoNombre = empleadoId ? (empleadosList.find((e) => e.id === empleadoId)?.nombre ?? null) : null;

    // Guardamos en estado global (incluyendo la duración real, necesaria para
    // calcular los horarios disponibles en el siguiente paso, y el nombre/precio
    // real del servicio o combo elegido para el resumen del último paso)
    if (comboId) {
      const combo = combosList.find((c) => c.id === comboId);
      const duracion = combo?.duracionAjustadaMinutos
        ?? combo?.servicios.reduce((total, cs) => total + cs.servicio.duracionMinutos, 0)
        ?? 30;
      setComboYEmpleado(comboId, empleadoId, duracion, combo?.nombre ?? '', combo?.precioTotal ?? '0.00', empleadoNombre);
    } else if (servicioId) {
      const servicio = serviciosList.find((s) => s.id === servicioId);
      setServicioYEmpleado(servicioId, empleadoId, servicio?.duracionMinutos ?? 30, servicio?.nombre ?? '', servicio?.precioBase ?? '0.00', empleadoNombre);
    } else {
      return;
    }

    // Navegamos al siguiente paso
    router.push(`/${tenantSlug}/reservar/fecha`);
  };

  // Prevenir desajuste de hidratación UI
  if (!isHydrated || loadingData) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-2 text-muted-foreground">
        <RefreshCw className="animate-spin text-primary" size={24} />
        <span className="text-xs font-semibold">Cargando catálogo de {tenant.nombreComercial}...</span>
      </div>
    );
  }

  const isSoloPreneur = empleadosList.length === 1;

  // Datos reales para el resumen lateral — misma lógica de lookup que handleContinue,
  // derivados del estado local en vez del store (que recién se llena al continuar).
  const comboSeleccionado = comboId ? combosList.find((c) => c.id === comboId) : undefined;
  const servicioSeleccionado = servicioId ? serviciosList.find((s) => s.id === servicioId) : undefined;
  const resumenNombre = comboSeleccionado?.nombre ?? servicioSeleccionado?.nombre;
  const resumenDuracion = comboSeleccionado
    ? (comboSeleccionado.duracionAjustadaMinutos ?? comboSeleccionado.servicios.reduce((t, cs) => t + cs.servicio.duracionMinutos, 0))
    : servicioSeleccionado?.duracionMinutos;
  const resumenPrecio = comboSeleccionado?.precioTotal ?? servicioSeleccionado?.precioBase;
  const resumenEmpleadoNombre = empleadoId === undefined
    ? undefined
    : (empleadoId ? empleadosList.find((e) => e.id === empleadoId)?.nombre ?? null : null);

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20 xl:flex xl:gap-8 xl:items-start">

      <div className="flex-1 min-w-0">
        {/* Paso 1: Selección de Servicio o Combo */}
        <ServiceSelection
          servicios={serviciosList}
          combos={combosList}
          selectedServicioId={servicioId}
          selectedComboId={comboId}
          onSelectServicio={handleSelectServicio}
          onSelectCombo={handleSelectCombo}
        />

        {/* Paso 2: Tarjeta de Perfil para Solo-preneur vs Selector Multiempleado */}
        <div className={`transition-opacity duration-500 ${(servicioId || comboId) ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
          {isSoloPreneur && empleadosList[0] ? (
            <BarberProfileCard empleado={empleadosList[0]} />
          ) : (
            <BarberSelection
              empleados={empleadosList}
              selectedId={empleadoId}
              onSelect={handleSelectEmpleado}
            />
          )}
        </div>
      </div>

      {/* Resumen lateral sticky — solo desktop ancho, mismo rol que el BottomAction en mobile */}
      <aside className="hidden xl:block w-[320px] shrink-0">
        <BookingSidebarSummary
          servicioNombre={resumenNombre}
          duracionMinutos={resumenDuracion}
          precio={resumenPrecio}
          empleadoNombre={resumenEmpleadoNombre}
        />
      </aside>

      {/* Acción Flotante */}
      <BottomAction disabled={!isValid} onClick={handleContinue}>
        <span>Continuar a Fecha y Hora</span>
        <ArrowRight className="ml-2" size={20} />
      </BottomAction>
    </div>
  );
}
