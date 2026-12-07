'use client';

import { CheckCircle2, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useTenant } from '@/lib/tenant-context';
import { Card } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  tenantSlug: string;
}

export function normalizarTelefonoWhatsApp(telefono: string | null | undefined): string | null {
  if (!telefono) return null;
  const digitos = telefono.replace(/\D/g, '');
  if (!digitos) return null;
  // Los números panameños locales tienen 8 dígitos y requieren prefijo 507 para wa.me.
  return digitos.length === 8 ? `507${digitos}` : digitos;
}

export function SuccessView({ tenantSlug }: Props) {
  const tenant = useTenant();
  const localWhatsApp = normalizarTelefonoWhatsApp(tenant.telefonoNegocio);
  const whatsappMsg = encodeURIComponent('¡Hola! Acabo de hacer una reserva mediante Volumetrix.');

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
        </div>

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
