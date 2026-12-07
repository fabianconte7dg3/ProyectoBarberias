import type { Metadata } from 'next';
import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { StatusScreen } from '@/components/shared/StatusScreen';

export const metadata: Metadata = {
  title: 'No encontrado · Volumetrix',
  description: 'El negocio o la página solicitada no existe o ya no está disponible.',
};

export default function NotFound() {
  return (
    <StatusScreen
      icon={<SearchX />}
      iconClassName="bg-surface border-border text-muted-foreground"
      eyebrow="Error 404"
      title="No encontramos esta página"
      description="El negocio o enlace que buscas no existe, cambió de dirección o ya no está disponible."
      actions={
        <Link href="/" className={buttonVariants({ variant: 'default' })}>
          Volver al inicio
        </Link>
      }
    />
  );
}
