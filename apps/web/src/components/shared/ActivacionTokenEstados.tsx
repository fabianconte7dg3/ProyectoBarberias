'use client';

import { useRouter } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Estado de carga mientras se verifica la vigencia del enlace de activación.
 */
export function EstadoVerificandoEnlace() {
  return (
    <div role="status" aria-live="polite" className="space-y-4 py-2">
      <div className="flex items-center justify-center gap-2 text-sm font-medium text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Verificando enlace de activación...</span>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}

export interface EnlaceActivacionInvalidoProps {
  descripcion: string;
  loginHref: string;
  loginLabel: string;
}

/**
 * Aviso mostrado cuando el enlace de activación falta, ya se usó o venció,
 * junto con un botón hacia la pantalla de inicio de sesión correspondiente.
 */
export function EnlaceActivacionInvalido({
  descripcion,
  loginHref,
  loginLabel,
}: EnlaceActivacionInvalidoProps) {
  const router = useRouter();

  return (
    <div className="space-y-5">
      <Alert variant="destructive" title="Este enlace no es válido, ya se usó o venció">
        {descripcion}
      </Alert>

      <Button
        type="button"
        size="lg"
        className="w-full"
        onClick={() => router.push(loginHref)}
      >
        <span>{loginLabel}</span>
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </div>
  );
}
