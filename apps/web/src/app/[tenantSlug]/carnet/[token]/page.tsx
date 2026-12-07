import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isValidTenantSlug } from '@/lib/tenant-routing';
import { CarnetPublicoClient } from '@/components/carnet/CarnetPublicoClient';

export const metadata: Metadata = {
  title: 'Carnet de salud',
  robots: {
    index: false,
    follow: false,
  },
  referrer: 'no-referrer',
};

export default async function CarnetPublicoPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; token: string }>;
}) {
  const { tenantSlug, token } = await params;

  if (!isValidTenantSlug(tenantSlug)) {
    notFound();
  }

  return <CarnetPublicoClient tenantSlug={tenantSlug} token={token} />;
}
