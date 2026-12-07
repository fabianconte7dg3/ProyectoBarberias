'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Store, LogOut, BarChart3, Menu, X } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { ToastProvider } from '@/components/ui/toast';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/super-admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/super-admin/tenants', label: 'Negocios', icon: Store },
];

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthScreen = pathname === '/super-admin/login' || pathname === '/super-admin/setup';

  // Gate del wizard de primer arranque: antes, /super-admin/setup/status solo se consultaba
  // desde login/page.tsx y setup/page.tsx — navegar directo a /super-admin (o cualquier ruta
  // bajo el shell) con la plataforma sin ningún SuperAdmin creado no redirigía a /setup, quedaba
  // a merced del fallo 401/403 de cada fetch individual de cada página. Solo marcamos la
  // verificación como completa cuando `necesitaSetup === false`: si redirigió a /super-admin/setup,
  // al volver tras completar el wizard debe re-consultar y apagar el skeleton sin recarga manual.
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const setupVerified = useRef(false);

  useEffect(() => {
    // En las pantallas de login/setup el render retorna antes de leer `checkingSetup`
    // (ver el early return de abajo), así que no hace falta apagarlo acá: hacerlo solo
    // provocaba un render en cascada.
    if (isAuthScreen || setupVerified.current) return;

    let cancelled = false;

    fetchApi<{ necesitaSetup: boolean }>('/super-admin/setup/status')
      .then((res) => {
        if (cancelled) return;
        if (res.necesitaSetup) {
          router.push('/super-admin/setup');
        } else {
          setupVerified.current = true;
          setCheckingSetup(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Error verificando status de setup:', err);
        setCheckingSetup(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthScreen, router]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const isNavActive = (href: string) =>
    href === '/super-admin' ? pathname === '/super-admin' : pathname.startsWith(href);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    try {
      await fetchApi('/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar: igual limpiamos la sesión local y redirigimos.
    }
    localStorage.removeItem('super_jwt');
    router.push('/super-admin/login');
  };

  if (isAuthScreen) {
    return (
      <ToastProvider>
        <div data-surface="executive" className="min-h-screen bg-surface text-foreground font-sans">
          {children}
        </div>
      </ToastProvider>
    );
  }

  if (checkingSetup) {
    return (
      <ToastProvider>
        <div
          data-surface="executive"
          className="min-h-screen bg-background text-foreground font-sans flex flex-col md:flex-row"
        >
          <div className="hidden md:flex w-[260px] shrink-0 bg-zinc-950 border-r border-zinc-800 p-6 flex-col gap-6">
            <Skeleton className="h-9 w-40 bg-zinc-800" />
            <div className="space-y-2">
              <Skeleton className="h-11 w-full bg-zinc-800" />
              <Skeleton className="h-11 w-full bg-zinc-800" />
            </div>
          </div>
          <div className="flex-1 p-6 md:p-8 max-w-7xl mx-auto w-full space-y-6">
            <Skeleton className="h-10 w-56" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          </div>
        </div>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <div data-surface="executive" className="min-h-screen bg-background text-foreground font-sans">
        {/* Cabecera móvil */}
        <header className="md:hidden sticky top-0 z-40 flex items-center justify-between h-14 px-4 bg-zinc-950 text-zinc-50 border-b border-zinc-800">
          <Link href="/super-admin" className="flex items-center gap-2.5 min-w-0">
            <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <BarChart3 size={18} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-tight truncate">Volumetrix</p>
              <p className="text-[11px] text-zinc-400 leading-tight">Super Admin</p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={mobileMenuOpen}
            aria-controls="super-admin-mobile-nav"
            className="inline-flex size-11 items-center justify-center rounded-lg text-zinc-200 hover:bg-zinc-800 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 cursor-pointer"
          >
            {mobileMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </header>

        {/* Menú desplegable móvil */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
              aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
            />
            <nav
              id="super-admin-mobile-nav"
              role="dialog"
              aria-modal="true"
              aria-label="Menú de Super Admin"
              className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-zinc-950 text-zinc-50 border-r border-zinc-800 flex flex-col py-5 shadow-2xl animate-in slide-in-from-left-4 duration-200"
            >
              <div className="px-5 pb-5 border-b border-zinc-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                    <BarChart3 size={18} aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-base font-semibold leading-tight">Volumetrix</p>
                    <p className="text-xs text-zinc-400">Super Admin</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Cerrar menú"
                  className="inline-flex size-11 items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const active = isNavActive(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        'flex items-center gap-3 px-3.5 min-h-11 rounded-lg text-sm font-medium transition-colors',
                        active
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-zinc-300 hover:text-white hover:bg-zinc-800/80',
                      )}
                    >
                      <Icon size={18} aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              <div className="px-3 pt-4 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-3.5 min-h-11 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer"
                >
                  <LogOut size={18} aria-hidden="true" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </nav>
          </div>
        )}

        {/* Sidebar escritorio (oscura para distinguir la consola de plataforma) */}
        <nav
          aria-label="Navegación principal"
          className="hidden md:flex flex-col h-screen w-[260px] fixed left-0 top-0 bg-zinc-950 text-zinc-50 border-r border-zinc-800 py-6 z-40"
        >
          <div className="px-6 mb-8 flex items-center gap-3">
            <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <BarChart3 size={18} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight tracking-tight text-white">Volumetrix</h1>
              <p className="text-xs text-zinc-400">Super Admin</p>
            </div>
          </div>

          <div className="flex-1 px-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 px-3.5 min-h-11 rounded-lg text-sm font-medium transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-zinc-300 hover:text-white hover:bg-zinc-900',
                  )}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="px-3 pt-4 border-t border-zinc-800">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3.5 min-h-11 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              <LogOut size={18} aria-hidden="true" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </nav>

        <main className="md:pl-[260px] min-h-screen">{children}</main>
      </div>
    </ToastProvider>
  );
}
