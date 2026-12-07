import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getTenantReservarPath, isValidTenantSlug } from '@/lib/tenant-routing';

export default async function TenantIndexPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  if (!isValidTenantSlug(tenantSlug)) {
    notFound();
  }
  const headerList = await headers();
  const target = getTenantReservarPath(tenantSlug, headerList.get('host'));
  if (!target) {
    notFound();
  }
  redirect(target);
}
