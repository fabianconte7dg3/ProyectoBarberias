'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { StatusScreen } from '@/components/shared/StatusScreen';

export interface ErrorFallbackProps {
  error: unknown;
  retry: () => void;
}

/**
 * UI compartida para los límites `error.tsx` de Next.js con acción de reintento.
 */
export function ErrorFallback({ error, retry }: ErrorFallbackProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatusScreen
      icon={<AlertTriangle />}
      iconClassName="bg-destructive-soft border-destructive-border text-destructive"
      eyebrow="Error inesperado"
      title="Algo salió mal"
      description="No pudimos cargar esta vista en este momento. Puedes intentar de nuevo o volver al inicio."
      actions={
        <>
          <Button type="button" onClick={() => retry()}>
            <RefreshCw aria-hidden="true" />
            <span>Reintentar</span>
          </Button>
          <Link href="/" className={buttonVariants({ variant: 'outline' })}>
            Ir al inicio
          </Link>
        </>
      }
    />
  );
}
