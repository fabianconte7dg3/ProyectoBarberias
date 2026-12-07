'use client';

import { useParams, useRouter } from 'next/navigation';
import { ShieldAlert, LogOut } from 'lucide-react';
import { useAdminStore } from '@/lib/adminStore';
import { fetchApi } from '@/lib/api';
import { Button } from '@/components/ui/button';

export function ImpersonationBanner() {
  const router = useRouter();
  const params = useParams();
  const tenantSlug = params?.tenantSlug as string | undefined;
  const impersonation = useAdminStore((state) =>
    !tenantSlug || state.tenantSlug === tenantSlug ? state.impersonation : null,
  );
  const storeLogout = useAdminStore((state) => state.logout);

  if (!impersonation?.active) return null;

  const handleExitImpersonation = async () => {
    try {
      await fetchApi('/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar: igual limpiamos localmente y volvemos a SuperAdmin.
    }
    storeLogout();
    router.push('/super-admin/tenants');
  };

  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 h-10 bg-warning-soft border-b border-warning-border text-warning px-3 sm:px-4 flex items-center justify-between sm:justify-center gap-2 sm:gap-3 text-xs font-medium"
    >
      <div className="flex items-center gap-2 min-w-0">
        <ShieldAlert size={15} className="shrink-0" aria-hidden="true" />
        <span className="truncate">
          Operando por impersonación de Super Admin ({impersonation.superAdminEmail})
        </span>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Salir de la impersonación"
        onClick={handleExitImpersonation}
        className="min-h-7 h-7 px-2.5 text-xs border-warning-border bg-background/80 text-warning hover:bg-background hover:text-foreground shrink-0"
      >
        <LogOut size={13} aria-hidden="true" />
        <span className="hidden sm:inline">Salir de la impersonación</span>
        <span className="sm:hidden">Salir</span>
      </Button>
    </div>
  );
}
