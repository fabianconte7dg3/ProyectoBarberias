'use client';

import { ReactNode, Suspense } from 'react';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { useTenant } from '@/lib/tenant-context';
import { PauseCircle } from 'lucide-react';
import { BookingStepper } from '@/components/booking/BookingStepper';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

function getBrandInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'V';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function ReservarLayoutContent({ children }: { children: ReactNode }) {
  const params = useParams();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tenantSlug = params.tenantSlug as string;
  const tenant = useTenant();
  const nombreNegocio = tenant.nombreComercial || tenantSlug.replace(/-/g, ' ');

  const isConfirmar = pathname.endsWith('/confirmar');
  const isSuccess = isConfirmar && searchParams.get('status') === 'success';
  const currentStep = isConfirmar ? 2 : pathname.endsWith('/fecha') ? 1 : 0;

  const pasos = [
    `${tenant.terminologiaServicio} y ${tenant.terminologiaEmpleado.toLowerCase()}`,
    'Fecha y hora',
    'Confirmar',
  ];

  return (
    <div className="min-h-screen bg-background sm:bg-surface w-full sm:py-6 md:py-8 sm:px-4">
      {/* Contenedor principal sin overflow-x-hidden para preservar position: sticky en escritorio */}
      <div className="mx-auto w-full max-w-5xl bg-background min-h-screen sm:min-h-0 sm:rounded-2xl sm:border sm:border-border flex flex-col overflow-x-clip">
        <header className="px-4 sm:px-8 pt-4 pb-4 border-b border-border bg-background sm:rounded-t-2xl space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {tenant.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={tenant.logoUrl}
                  alt={nombreNegocio}
                  className="size-9 sm:size-10 rounded-lg object-cover border border-border shrink-0"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="size-9 sm:size-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs sm:text-sm font-semibold tracking-tight shrink-0"
                >
                  {getBrandInitials(nombreNegocio)}
                </div>
              )}

              <div className="min-w-0">
                <h1 className="text-[15px] sm:text-lg font-semibold tracking-tight text-foreground truncate">
                  {nombreNegocio}
                </h1>
                <p className="text-xs text-muted-foreground truncate">
                  Reserva de cita en línea
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Badge
                variant={tenant.killSwitchActivo ? 'warning' : 'success'}
                dot
                className="hidden sm:inline-flex"
              >
                {tenant.killSwitchActivo ? 'Reserva pausada' : 'Agenda abierta'}
              </Badge>

              {!tenant.killSwitchActivo && !isSuccess && (
                <Badge variant="neutral" className="tabular">
                  Paso {currentStep + 1} de 3
                </Badge>
              )}
            </div>
          </div>

          {!tenant.killSwitchActivo && !isSuccess && (
            <BookingStepper steps={pasos} currentStep={currentStep} />
          )}
        </header>

        {/* Contenido Dinámico de Reserva — bloqueado por completo mientras la Pausa de
            Auto-Servicio esté activa (ver matriz-permisos-y-bloqueos.md §2). El backend
            ya rechaza cualquier POST público con 503 en este estado (KillSwitchGuard);
            este banner evita que el cliente recorra todo el wizard solo para toparse
            con ese error al final. */}
        <main className="flex-1 px-4 py-5 sm:p-6 md:p-8">
          {tenant.killSwitchActivo ? (
            <div className="py-10 sm:py-14 flex items-center justify-center">
              <Card variant="surface" className="max-w-md w-full p-6 sm:p-8 text-center space-y-4">
                <div className="mx-auto size-14 rounded-full bg-warning-soft border border-warning-border flex items-center justify-center text-warning">
                  <PauseCircle className="size-7" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-foreground">
                    Reservas pausadas temporalmente
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {nombreNegocio} no está aceptando reservas en línea en este momento. Por favor
                    contáctanos directamente o intenta de nuevo más tarde.
                  </p>
                </div>
              </Card>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}

export default function ReservarLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs font-medium text-muted-foreground">
          Cargando...
        </div>
      }
    >
      <ReservarLayoutContent>{children}</ReservarLayoutContent>
    </Suspense>
  );
}
