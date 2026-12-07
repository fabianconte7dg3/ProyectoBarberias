'use client';
import { CheckCircle2, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useTenant } from '@/lib/tenant-context';

interface Props {
  tenantSlug: string;
  // Para un deep-link a WhatsApp si tuviéramos los datos guardados en URL o DB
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
  const whatsappMsg = encodeURIComponent("¡Hola! Acabo de hacer una reserva mediante Volumetrix.");

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center animate-in zoom-in-95 duration-500 fade-in">
      <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center mb-6">
        <CheckCircle2 size={40} className="text-emerald-600 dark:text-emerald-400" />
      </div>

      <h2 className="text-2xl font-bold text-foreground mb-2">¡Reserva Confirmada!</h2>
      <p className="text-muted-foreground mb-8 max-w-[280px]">
        Te esperamos en {tenant.nombreComercial}. Si necesitas cancelar, por favor avísanos con tiempo.
      </p>

      <div className="space-y-3 w-full">
        {localWhatsApp && (
          <a
            href={`https://wa.me/${localWhatsApp}?text=${whatsappMsg}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center w-full p-4 bg-[#25D366] text-white rounded-xl font-bold text-lg transition-all active:scale-95 shadow-sm"
          >
            <MessageCircle size={20} className="mr-2" />
            Avisar por WhatsApp
          </a>
        )}

        <Link
          href={`/${tenantSlug}/reservar`}
          className="flex items-center justify-center w-full p-4 bg-secondary text-secondary-foreground rounded-xl font-bold text-lg transition-all active:scale-95"
        >
          Volver al Inicio
        </Link>
      </div>
    </div>
  );
}
