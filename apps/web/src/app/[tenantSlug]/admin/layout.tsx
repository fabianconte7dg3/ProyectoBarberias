'use client';

import { ReactNode, useMemo } from 'react';
import { useParams, usePathname } from 'next/navigation';
import { useAdminStore } from '@/lib/adminStore';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { ImpersonationBanner } from '@/components/admin/ImpersonationBanner';
import { AdminAuthContext, useAdminAuth } from '@/hooks/useAdminAuth';
import { useRenovarSesion } from '@/hooks/useRenovarSesion';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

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
  useRenovarSesion(isAuthorized);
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
        <Card className="max-w-sm w-full shadow-xs">
          <CardContent className="p-6 text-center space-y-4">
            <Alert variant="destructive" title="No se pudo verificar la sesión" className="text-left">
              {authError || 'Error de conexión con el servidor. Intenta nuevamente.'}
            </Alert>
            <Button type="button" onClick={retry} className="w-full">
              Reintentar
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isChecking || !isAuthorized) {
    return (
      <div className="min-h-screen w-full bg-background text-foreground font-sans flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  return (
    <AdminAuthContext.Provider value={authContextValue}>
      <div className="min-h-screen w-full bg-background text-foreground font-sans">
        {/* Navegación fuera de lo impreso (recetas) */}
        <div className="contents print:hidden">
          <ImpersonationBanner />
          <AdminSidebar />
        </div>
        <div
          className={cn(
            'md:ml-64 min-w-0 flex flex-col min-h-screen pb-20 md:pb-0 print:ml-0! print:min-h-0! print:p-0!',
            isImpersonating && 'pt-10',
          )}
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
