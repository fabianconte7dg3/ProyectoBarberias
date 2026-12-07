'use client';

import { useEffect, useState, Suspense } from 'react';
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
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { MAX_MOTIVO_CITA, reservaClienteSchema } from '@/lib/types';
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
    reset,
  } = useBookingStore();

  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [motivo, setMotivo] = useState('');
  const [motivoTouched, setMotivoTouched] = useState(false);
  const [status, setStatus] = useState<FormStatus>(isSuccessQuery ? 'success' : 'idle');
  const [errorMessage, setErrorMessage] = useState('');

  const motivoRequerido = requiereMotivo(tenant.industria);

  useEffect(() => {
    if (isHydrated && status !== 'success') {
      if ((!servicioId && !comboId) || !fecha || !hora) {
        router.replace(`/${tenantSlug}/reservar`);
      }
    }
  }, [isHydrated, status, servicioId, comboId, fecha, hora, router, tenantSlug]);

  const motivoTrimmed = motivo.trim();
  const motivoError =
    motivoTrimmed.length > MAX_MOTIVO_CITA
      ? `El motivo no puede superar los ${MAX_MOTIVO_CITA} caracteres`
      : motivoRequerido && motivoTouched && motivoTrimmed.length === 0
        ? 'Indica el motivo de la visita para continuar'
        : undefined;

  const isValid =
    reservaClienteSchema.safeParse({ nombre, telefono }).success &&
    motivoTrimmed.length <= MAX_MOTIVO_CITA &&
    (!motivoRequerido || motivoTrimmed.length > 0);

  const handleConfirm = async () => {
    if (!isValid || status === 'loading') return;

    setStatus('loading');
    setErrorMessage('');

    try {
      let clienteId = '';
      try {
        const nuevoCliente = await fetchPublic<{ id: string }>('/clientes/publico', {
          method: 'POST',
          headers: {
            'x-tenant-slug': tenantSlug,
          },
          body: JSON.stringify({
            nombreCompleto: nombre.trim(),
            telefonoWhatsapp: telefono.trim(),
          }),
        });
        clienteId = nuevoCliente.id;
      } catch (err) {
        console.error('Error asociando cliente en reserva pública:', err);
        throw new Error(mensajeDeError(err) || 'No se pudo asociar la ficha del cliente.');
      }

      const inicioEstimado = `${fecha}T${hora}:00-05:00`;
      const citaPayload: Record<string, unknown> = {
        ...(comboId ? { comboId } : { servicioId }),
        clienteId,
        inicioEstimado,
        origen: 'web_publica',
        ...(motivo.trim() && { notas: motivo.trim() }),
      };
      if (empleadoId && empleadoId.trim().length > 0) {
        citaPayload.empleadoId = empleadoId;
      }
      await fetchPublic('/citas/publica', {
        method: 'POST',
        headers: {
          'x-tenant-slug': tenantSlug,
        },
        body: JSON.stringify(citaPayload),
      });

      reset();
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
    return <SuccessView tenantSlug={tenantSlug} />;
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
            <Alert variant="destructive" title="No se pudo procesar la reserva">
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
