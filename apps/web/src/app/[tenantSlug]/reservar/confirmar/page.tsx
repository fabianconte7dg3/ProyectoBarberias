'use client';

import { useEffect, useRef, useState, Suspense } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { format, parse } from 'date-fns';
import { useBookingStore } from '@/lib/store';
import { useHydration } from '@/hooks/useHydration';
import { BookingSummary } from '@/components/booking/BookingSummary';
import { BookingSidebarSummary } from '@/components/booking/BookingSidebarSummary';
import { ClientForm } from '@/components/booking/ClientForm';
import { SuccessView } from '@/components/booking/SuccessView';
import { BottomAction } from '@/components/ui/BottomAction';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ArrowLeft, CalendarOff, Loader2 } from 'lucide-react';
import {
  MAX_ESPECIE_PACIENTE,
  MAX_MOTIVO_CITA,
  MAX_NOMBRE_PACIENTE,
  reservaClienteSchema,
} from '@/lib/types';
import { normalizarTelefonoE164 } from '@/lib/telefono';
import { fetchPublic } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import { requiereMotivo } from '@/lib/industrias';

type FormStatus = 'idle' | 'loading' | 'error' | 'success';

function ConfirmarContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const tenantSlug = params.tenantSlug as string;
  const tenant = useTenant();
  const isSuccessQuery = searchParams.get('status') === 'success';
  const isHydrated = useHydration();

  const {
    servicioId,
    comboId,
    empleadoId,
    itemNombre,
    itemPrecio,
    duracionMinutos,
    empleadoNombre,
    fecha,
    hora,
    ultimaReserva,
    setUltimaReserva,
    clearEmpleado,
    reset,
  } = useBookingStore();

  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [pacienteNombre, setPacienteNombre] = useState('');
  const [pacienteNombreTouched, setPacienteNombreTouched] = useState(false);
  const [pacienteEspecie, setPacienteEspecie] = useState('');
  const [pacienteEspecieTouched, setPacienteEspecieTouched] = useState(false);
  const [paraOtraPersona, setParaOtraPersona] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [motivoTouched, setMotivoTouched] = useState(false);
  const [status, setStatus] = useState<FormStatus>(isSuccessQuery ? 'success' : 'idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [profesionalNoDisponible, setProfesionalNoDisponible] = useState<string | null>(null);
  const errorAlertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (status === 'error') {
      errorAlertRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [status, errorMessage]);

  const motivoRequerido = requiereMotivo(tenant.industria);
  const esVeterinaria = tenant.industria === 'veterinaria';
  const esClinicaMedica = tenant.industria === 'clinica_medica';
  const campoEspecie = esVeterinaria
    ? tenant.configCamposPersonalizados.find(
        (c) => c.entidad === 'paciente' && c.clave === 'especie',
      )
    : undefined;
  const especieRequerida = Boolean(campoEspecie?.requerido);
  const pacienteNombreRequerido = esVeterinaria || (esClinicaMedica && paraOtraPersona);

  useEffect(() => {
    if (isHydrated && status !== 'success' && !profesionalNoDisponible) {
      if ((!servicioId && !comboId) || !fecha || !hora) {
        router.replace(`/${tenantSlug}/reservar`);
      }
    }
  }, [
    isHydrated,
    status,
    profesionalNoDisponible,
    servicioId,
    comboId,
    fecha,
    hora,
    router,
    tenantSlug,
  ]);

  const motivoTrimmed = motivo.trim();
  const motivoError =
    motivoTrimmed.length > MAX_MOTIVO_CITA
      ? `El motivo no puede superar los ${MAX_MOTIVO_CITA} caracteres`
      : motivoRequerido && motivoTouched && motivoTrimmed.length === 0
        ? 'Indica el motivo de la visita para continuar'
        : undefined;

  const pacienteNombreLimpio = pacienteNombre.trim().replace(/\s+/g, ' ');
  const pacienteEspecieLimpia = pacienteEspecie.trim().replace(/\s+/g, ' ');

  const pacienteNombreError =
    pacienteNombreLimpio.length > MAX_NOMBRE_PACIENTE
      ? `El nombre no puede superar los ${MAX_NOMBRE_PACIENTE} caracteres`
      : pacienteNombreRequerido && pacienteNombreTouched && pacienteNombreLimpio.length === 0
        ? esVeterinaria
          ? 'Indica el nombre de la mascota para continuar'
          : 'Indica el nombre del paciente para continuar'
        : undefined;

  const pacienteEspecieError =
    pacienteEspecieLimpia.length > MAX_ESPECIE_PACIENTE
      ? `La especie no puede superar los ${MAX_ESPECIE_PACIENTE} caracteres`
      : campoEspecie &&
          especieRequerida &&
          pacienteEspecieTouched &&
          pacienteEspecieLimpia.length === 0
        ? 'Indica la especie de la mascota para continuar'
        : undefined;

  const isValid =
    reservaClienteSchema.safeParse({ nombre, telefono }).success &&
    motivoTrimmed.length <= MAX_MOTIVO_CITA &&
    (!motivoRequerido || motivoTrimmed.length > 0) &&
    (!pacienteNombreRequerido || pacienteNombreLimpio.length > 0) &&
    pacienteNombreLimpio.length <= MAX_NOMBRE_PACIENTE &&
    (!campoEspecie || !especieRequerida || pacienteEspecieLimpia.length > 0) &&
    pacienteEspecieLimpia.length <= MAX_ESPECIE_PACIENTE;

  const handleConfirm = async () => {
    if (!isValid || status === 'loading') return;

    setStatus('loading');
    setErrorMessage('');

    try {
      if (empleadoId && empleadoId.trim().length > 0) {
        let profesionalDeshabilitado = false;
        let nombreProfesional = empleadoNombre || null;
        try {
          const staffData = await fetchPublic<
            Array<{ id: string; nombreCompleto?: string; rol: string; recibeReservas?: boolean }>
          >(`/auth/staff/${tenantSlug}`);
          if (Array.isArray(staffData)) {
            const miembro = staffData.find((s) => s.id === empleadoId);
            if (
              !miembro ||
              (miembro.rol !== 'empleado' && miembro.rol !== 'admin') ||
              miembro.recibeReservas === false
            ) {
              profesionalDeshabilitado = true;
              nombreProfesional = nombreProfesional || miembro?.nombreCompleto || null;
            }
          }
        } catch {
          // Si la comprobación falla por red, seguir como hoy; el servidor rechaza si aplica.
        }

        if (profesionalDeshabilitado) {
          setProfesionalNoDisponible(nombreProfesional || tenant.terminologiaEmpleado);
          clearEmpleado();
          setStatus('idle');
          return;
        }
      }

      let clienteId = '';
      try {
        const nuevoCliente = await fetchPublic<{ id: string }>('/clientes/publico', {
          method: 'POST',
          headers: {
            'x-tenant-slug': tenantSlug,
          },
          body: JSON.stringify({
            nombreCompleto: nombre.trim(),
            telefonoWhatsapp: normalizarTelefonoE164(telefono) ?? telefono.trim(),
          }),
        });
        clienteId = nuevoCliente.id;
      } catch (err) {
        console.error('Error asociando cliente en reserva pública:', err);
        throw new Error(mensajeDeError(err) || 'No se pudo asociar la ficha del cliente.');
      }

      const inicioEstimado = `${fecha}T${hora}:00-05:00`;
      const nombrePacienteFinal =
        esVeterinaria || (esClinicaMedica && paraOtraPersona) ? pacienteNombreLimpio : '';
      const citaPayload: Record<string, unknown> = {
        ...(comboId ? { comboId } : { servicioId }),
        clienteId,
        inicioEstimado,
        origen: 'web_publica',
        ...(motivo.trim() && { notas: motivo.trim() }),
        ...(nombrePacienteFinal && { pacienteNombre: nombrePacienteFinal }),
        ...(esVeterinaria &&
          campoEspecie &&
          pacienteEspecieLimpia && { pacienteEspecie: pacienteEspecieLimpia }),
      };
      if (empleadoId && empleadoId.trim().length > 0) {
        citaPayload.empleadoId = empleadoId;
      }
      const cita = await fetchPublic<{ empleadoId?: string } | null>('/citas/publica', {
        method: 'POST',
        headers: {
          'x-tenant-slug': tenantSlug,
        },
        body: JSON.stringify(citaPayload),
      });

      // Con «Cualquiera», quien atiende lo asigna el servidor al crear la cita.
      let atiende = empleadoNombre || null;
      if (!atiende && cita?.empleadoId) {
        try {
          const staff = await fetchPublic<Array<{ id: string; nombreCompleto?: string }>>(
            `/auth/staff/${tenantSlug}`,
          );
          atiende = staff.find((s) => s.id === cita.empleadoId)?.nombreCompleto ?? null;
        } catch {
          // La cita ya quedó creada: se confirma sin ese dato.
        }
      }

      reset();
      setUltimaReserva({
        fecha: fecha!,
        hora: hora!,
        servicioNombre: itemNombre || tenant.terminologiaServicio,
        precio: itemPrecio || '0.00',
        empleadoNombre: atiende,
        pacienteNombre: nombrePacienteFinal || null,
      });
      router.replace(`/${tenantSlug}/reservar/confirmar?status=success`);
      setStatus('success');
    } catch (error) {
      console.error('Error al confirmar reserva:', error);
      setStatus('error');
      setErrorMessage(
        mensajeDeError(error) ||
          'Error al guardar la reserva en el calendario. Por favor intenta nuevamente.',
      );
    }
  };

  const handleFormChange = (field: 'nombre' | 'telefono', value: string) => {
    if (field === 'nombre') setNombre(value);
    if (field === 'telefono') setTelefono(value);
  };

  if (!isHydrated) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center text-xs font-medium text-muted-foreground">
        Cargando...
      </div>
    );
  }

  if (status === 'success') {
    return <SuccessView tenantSlug={tenantSlug} reserva={ultimaReserva} />;
  }

  if (profesionalNoDisponible) {
    const empleadoLabelLower = tenant.terminologiaEmpleado.toLowerCase();
    return (
      <div className="py-10 sm:py-14 flex items-center justify-center">
        <Card
          variant="surface"
          role="alert"
          className="max-w-md w-full p-6 sm:p-8 text-center space-y-4"
        >
          <div className="mx-auto size-14 rounded-full bg-surface-hover border border-border flex items-center justify-center text-muted-foreground">
            <CalendarOff className="size-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-foreground">
              {profesionalNoDisponible} no recibe reservas en línea
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Este {empleadoLabelLower} ya no está recibiendo reservas en línea en este momento.
              Elige otra opción para continuar.
            </p>
          </div>
          <Button type="button" onClick={() => router.replace(`/${tenantSlug}/reservar`)}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Cambiar de {empleadoLabelLower}</span>
          </Button>
        </Card>
      </div>
    );
  }

  const fechaEfectiva = fecha || format(new Date(), 'yyyy-MM-dd');
  const horaEfectiva = hora || '12:00';
  const displayTime = format(parse(horaEfectiva, 'HH:mm', new Date()), 'hh:mm a');
  const empleadoLabel =
    empleadoNombre || `Cualquier ${tenant.terminologiaEmpleado.toLowerCase()} disponible`;

  const missingDataHint = `Completa tu nombre${motivoRequerido ? ', WhatsApp y motivo' : ' y WhatsApp'} para confirmar`;

  const mobileSummary = (
    <div>
      <p className="text-xs text-muted-foreground truncate">
        {itemNombre || tenant.terminologiaServicio} · {displayTime}
      </p>
      <p className="text-sm font-bold text-foreground tabular">
        ${Number(itemPrecio || 0).toFixed(2)}
        {!isValid && (
          <span className="text-xs font-medium text-primary ml-1.5">· Completa tus datos</span>
        )}
      </p>
    </div>
  );

  return (
    <>
      <div className="lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start">
        <div className="min-w-0 space-y-6">
          <div className="space-y-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => router.back()}
              className="-ml-3 text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>Volver a fecha y hora</span>
            </Button>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Confirmar reserva
              </h2>
              <p className="text-xs text-muted-foreground">
                Revisa los detalles y completa tus datos de contacto
              </p>
            </div>
          </div>

          {status === 'error' && (
            <Alert
              ref={errorAlertRef}
              variant="destructive"
              role="alert"
              title="No se pudo procesar la reserva"
            >
              {errorMessage}
            </Alert>
          )}

          {/* Resumen inline en móvil/tablet; en escritorio va en el sidebar sticky */}
          <div className="lg:hidden">
            <BookingSummary
              servicioNombre={itemNombre || tenant.terminologiaServicio}
              empleadoNombre={empleadoLabel}
              fecha={fechaEfectiva}
              hora={horaEfectiva}
              precio={itemPrecio || '0.00'}
            />
          </div>

          <ClientForm nombre={nombre} telefono={telefono} onChange={handleFormChange} />

          {esVeterinaria && (
            <section aria-labelledby="booking-pet-title" className="space-y-4">
              <h3
                id="booking-pet-title"
                className="text-base font-semibold tracking-tight text-foreground"
              >
                Datos de tu mascota
              </h3>
              <div className="space-y-4">
                <Field
                  id="paciente-nombre"
                  label="Nombre de la mascota"
                  error={pacienteNombreError}
                  required
                >
                  <Input
                    type="text"
                    value={pacienteNombre}
                    onChange={(e) => setPacienteNombre(e.target.value)}
                    onBlur={() => setPacienteNombreTouched(true)}
                    maxLength={MAX_NOMBRE_PACIENTE}
                    placeholder="Ej. Firulais, Luna"
                  />
                </Field>

                {campoEspecie && (
                  <Field
                    id="paciente-especie"
                    label={campoEspecie.etiqueta}
                    error={pacienteEspecieError}
                    required={especieRequerida}
                  >
                    <Input
                      type="text"
                      value={pacienteEspecie}
                      onChange={(e) => setPacienteEspecie(e.target.value)}
                      onBlur={() => setPacienteEspecieTouched(true)}
                      maxLength={MAX_ESPECIE_PACIENTE}
                      placeholder="Ej. Perro, Gato"
                    />
                  </Field>
                )}
              </div>
            </section>
          )}

          {esClinicaMedica && (
            <section aria-labelledby="booking-patient-title" className="space-y-3">
              <h3 id="booking-patient-title" className="sr-only">
                Paciente
              </h3>
              <Switch
                id="para-otra-persona"
                checked={paraOtraPersona}
                onCheckedChange={(checked) => {
                  setParaOtraPersona(checked);
                  if (!checked) {
                    setPacienteNombre('');
                    setPacienteNombreTouched(false);
                  }
                }}
                label="La cita es para otra persona"
                description="Activa esta opción si agendas para un familiar o dependiente"
              />

              {paraOtraPersona && (
                <Field
                  id="paciente-nombre"
                  label="Nombre del paciente"
                  error={pacienteNombreError}
                  required
                >
                  <Input
                    type="text"
                    value={pacienteNombre}
                    onChange={(e) => setPacienteNombre(e.target.value)}
                    onBlur={() => setPacienteNombreTouched(true)}
                    maxLength={MAX_NOMBRE_PACIENTE}
                    placeholder="Ej. Sofía Martínez"
                  />
                </Field>
              )}
            </section>
          )}

          {motivoRequerido && (
            <Field id="motivo" label="Motivo de la visita" error={motivoError} required>
              <Textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                onBlur={() => setMotivoTouched(true)}
                maxLength={MAX_MOTIVO_CITA}
                placeholder="Ej. Chequeo de rutina, vacunación, síntoma que presenta..."
                rows={3}
              />
            </Field>
          )}
        </div>

        <aside className="hidden lg:block lg:sticky lg:top-6">
          <BookingSidebarSummary
            servicioNombre={itemNombre || tenant.terminologiaServicio}
            duracionMinutos={duracionMinutos || 30}
            precio={itemPrecio || '0.00'}
            empleadoNombre={empleadoNombre}
            fecha={fechaEfectiva}
            hora={horaEfectiva}
            actionLabel={status === 'loading' ? 'Guardando cita...' : 'Confirmar reserva'}
            actionDisabled={!isValid || status === 'loading'}
            actionLoading={status === 'loading'}
            actionHint={!isValid ? missingDataHint : undefined}
            onAction={handleConfirm}
          />
        </aside>
      </div>

      <div className="lg:hidden">
        <BottomAction
          onClick={handleConfirm}
          disabled={!isValid || status === 'loading'}
          summary={mobileSummary}
        >
          {status === 'loading' ? (
            <span className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Guardando...</span>
            </span>
          ) : (
            <span>Confirmar reserva</span>
          )}
        </BottomAction>
      </div>
    </>
  );
}

export default function ConfirmarPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[40vh] flex items-center justify-center text-xs font-medium text-muted-foreground">
          Cargando...
        </div>
      }
    >
      <ConfirmarContent />
    </Suspense>
  );
}
