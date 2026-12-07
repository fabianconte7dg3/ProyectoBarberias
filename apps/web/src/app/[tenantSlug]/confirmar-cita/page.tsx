'use client';

import { useEffect, useState, Suspense } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { fetchPublic } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import { Card } from '@/components/ui/card';

type Status = 'loading' | 'success' | 'error';

function getBrandInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'V';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

// Página de respaldo web para el link de confirmación de cita enviado por
// WhatsApp — ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §2. El propio
// mensaje de WhatsApp trae este link con citaId+token; esta página solo hace
// el POST y muestra el resultado, no requiere que el cliente escriba nada.
function ConfirmarCitaContent() {
  const searchParams = useSearchParams();
  const tenant = useTenant();
  const citaId = searchParams.get('citaId') || '';
  const token = searchParams.get('token') || '';

  const enlaceInvalido = !citaId || !token;

  const [status, setStatus] = useState<Status>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  const estadoEfectivo: Status = enlaceInvalido ? 'error' : status;
  const mensajeEfectivo = enlaceInvalido
    ? 'El enlace de confirmación no es válido.'
    : errorMessage;

  useEffect(() => {
    if (enlaceInvalido) return;

    fetchPublic(`/citas/publica/${citaId}/confirmar?token=${encodeURIComponent(token)}`, {
      method: 'POST',
    })
      .then(() => setStatus('success'))
      .catch((err: unknown) => {
        setStatus('error');
        setErrorMessage(
          mensajeDeError(err, 'El enlace de confirmación es inválido o ya expiró.'),
        );
      });
  }, [citaId, token, enlaceInvalido]);

  const nombreNegocio = tenant.nombreComercial;

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4 py-10">
      <Card className="max-w-md w-full p-6 sm:p-8 text-center space-y-6">
        <div className="flex items-center justify-center gap-2.5 pb-4 border-b border-border">
          {tenant.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tenant.logoUrl}
              alt={nombreNegocio}
              className="size-8 rounded-lg object-cover border border-border shrink-0"
            />
          ) : (
            <div
              aria-hidden="true"
              className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs font-semibold shrink-0"
            >
              {getBrandInitials(nombreNegocio)}
            </div>
          )}
          <span className="text-sm font-semibold text-foreground truncate">{nombreNegocio}</span>
        </div>

        {estadoEfectivo === 'loading' && (
          <div className="py-4 space-y-3">
            <div className="mx-auto size-14 rounded-full bg-primary-soft border border-primary-border flex items-center justify-center text-primary">
              <Loader2 className="size-7 animate-spin" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">Confirmando tu cita...</p>
          </div>
        )}

        {estadoEfectivo === 'success' && (
          <div className="py-2 space-y-2">
            <div className="mx-auto size-14 rounded-full bg-success-soft border border-success-border flex items-center justify-center text-success mb-4">
              <CheckCircle2 className="size-7" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">¡Cita confirmada!</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Gracias por confirmar. Te esperamos en {nombreNegocio}.
            </p>
          </div>
        )}

        {estadoEfectivo === 'error' && (
          <div className="py-2 space-y-2">
            <div className="mx-auto size-14 rounded-full bg-destructive-soft border border-destructive-border flex items-center justify-center text-destructive mb-4">
              <AlertTriangle className="size-7" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              No se pudo confirmar
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">{mensajeEfectivo}</p>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function ConfirmarCitaPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs font-medium text-muted-foreground">
          Cargando...
        </div>
      }
    >
      <ConfirmarCitaContent />
    </Suspense>
  );
}
