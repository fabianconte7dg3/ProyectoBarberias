'use client';

import { CheckCircle2, MessageCircle, PawPrint, User } from 'lucide-react';
import Link from 'next/link';
import { useTenant } from '@/lib/tenant-context';
import { Card } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BookingSummary } from '@/components/booking/BookingSummary';
import type { UltimaReserva } from '@/lib/store';
import { normalizarTelefonoWhatsApp } from '@/lib/telefono';

export { normalizarTelefonoWhatsApp };

interface Props {
  tenantSlug: string;
  reserva?: UltimaReserva | null;
}

export function SuccessView({ tenantSlug, reserva }: Props) {
  const tenant = useTenant();
  const localWhatsApp = normalizarTelefonoWhatsApp(tenant.telefonoNegocio);
  const whatsappMsg = encodeURIComponent('¡Hola! Acabo de hacer una reserva mediante Volumetrix.');
  const nombrePaciente = reserva?.pacienteNombre?.trim();
  const etiquetaPaciente = tenant.industria === 'veterinaria' ? 'Mascota' : 'Paciente';

  return (
    <div className="py-6 sm:py-10 flex items-center justify-center">
      <Card className="w-full max-w-md p-6 sm:p-8 text-center space-y-6">
        <div className="mx-auto size-16 rounded-full bg-success-soft border border-success-border flex items-center justify-center text-success">
          <CheckCircle2 className="size-8" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            ¡Reserva confirmada!
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Te esperamos en {tenant.nombreComercial}. Si necesitas cancelar, por favor avísanos con tiempo.
          </p>
          {nombrePaciente && (
            <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-foreground">
              {tenant.industria === 'veterinaria' ? (
                <PawPrint className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              ) : (
                <User className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              )}
              <span>
                {etiquetaPaciente}: <strong>{nombrePaciente}</strong>
              </span>
            </div>
          )}
        </div>

        {reserva && (
          <div className="text-left">
            <BookingSummary
              servicioNombre={reserva.servicioNombre}
              empleadoNombre={reserva.empleadoNombre}
              fecha={reserva.fecha}
              hora={reserva.hora}
              precio={reserva.precio}
            />
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {localWhatsApp && (
            <a
              href={`https://wa.me/${localWhatsApp}?text=${whatsappMsg}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 w-full min-h-12 h-12 px-5 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-[15px] font-semibold transition-colors"
            >
              <MessageCircle className="size-5" aria-hidden="true" />
              <span>Avisar por WhatsApp</span>
            </a>
          )}

          <Link
            href={`/${tenantSlug}/reservar`}
            className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-full')}
          >
            Volver al inicio
          </Link>
        </div>
      </Card>
    </div>
  );
}
