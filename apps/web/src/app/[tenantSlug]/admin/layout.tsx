'use client';

import { ReactNode, useMemo } from 'react';
import { useParams, usePathname } from 'next/navigation';
import { useAdminStore } from '@/lib/adminStore';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { ImpersonationBanner } from '@/components/admin/ImpersonationBanner';
import { AdminAuthContext, useAdminAuth } from '@/hooks/useAdminAuth';

function ProtectedAdminShell({ children }: { children: ReactNode }) {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const {
    currentUser,
    isChecking,
    isAuthorized,
    isError,
    authError,
    retry,
    verifiedAt,
  } = useAdminAuth({ tenantSlug });
  const isImpersonating = useAdminStore((state) =>
    state.tenantSlug === tenantSlug ? (state.impersonation?.active ?? false) : false,
  );

  const authContextValue = useMemo(
    () => ({
      tenantSlug,
      user: currentUser,
      verifiedAt,
    }),
    [tenantSlug, currentUser, verifiedAt],
  );

  if (isError) {
    return (
      <div className="min-h-screen w-full bg-background text-foreground font-sans flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-card border border-border rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <p className="text-sm font-bold text-foreground">
            No se pudo verificar la sesión
          </p>
          <p className="text-xs text-muted-foreground">
            {authError || 'Error de conexión con el servidor. Intenta nuevamente.'}
          </p>
          <button
            type="button"
            onClick={retry}
            className="px-4 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl hover:opacity-90 transition-opacity"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (isChecking || !isAuthorized) {
    return (
      <div className="min-h-screen w-full bg-background text-foreground font-sans flex items-center justify-center p-4 text-sm font-semibold text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  return (
    <AdminAuthContext.Provider value={authContextValue}>
      <div className="min-h-screen w-full bg-background text-foreground font-sans">
        <ImpersonationBanner />
        <AdminSidebar />
        <div
          className={`md:ml-64 min-w-0 flex flex-col min-h-screen ${isImpersonating ? 'pt-10' : ''}`}
        >
          {children}
        </div>
      </div>
    </AdminAuthContext.Provider>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isAuthScreen = pathname?.endsWith('/admin/login');

  if (isAuthScreen) {
    return <div className="min-h-screen w-full bg-background text-foreground font-sans">{children}</div>;
  }

  return <ProtectedAdminShell>{children}</ProtectedAdminShell>;
}
