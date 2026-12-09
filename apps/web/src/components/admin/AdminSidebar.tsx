'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { useRouter, usePathname, useParams } from 'next/navigation';
import {
  Calendar,
  UserCheck,
  Users,
  Package,
  Wallet,
  Database,
  Settings,
  Armchair,
  Clock,
  LogOut,
  X,
  Link2,
  Check,
  Stethoscope,
  BarChart3,
  MoreHorizontal,
  PawPrint,
  type LucideProps,
} from 'lucide-react';
import { useTenant } from '@/lib/tenant-context';
import { buildTenantPublicUrl } from '@/lib/tenant-url';
import { useAdminStore } from '@/lib/adminStore';
import { fetchApi } from '@/lib/api';
import { getTerminologiaAtencion, requierePaciente, tieneCarnetSalud } from '@/lib/industrias';
import { getIndustryIconComponent } from '@/components/shared/IndustryIcon';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  shortLabel?: string;
  href: string;
  icon: ComponentType<LucideProps>;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function getBusinessInitials(name?: string): string {
  if (!name) return 'N';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'N';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const GRID_COLS_CLASS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
};

export function AdminSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const {
    nombreComercial,
    logoUrl,
    terminologiaEmpleado,
    terminologiaServicio,
    industria,
  } = useTenant();
  const mostrarCarnetSalud = tieneCarnetSalud(industria);
  const terminologiaAtencion = getTerminologiaAtencion(industria);
  const miEspacioIcon = terminologiaAtencion.esBarberia ? Armchair : Clock;
  const servicioIcon = getIndustryIconComponent(industria);
  const currentUser = useAdminStore((state) =>
    state.tenantSlug === tenantSlug ? state.user : null,
  );
  const logoutStore = useAdminStore((state) => state.logout);
  const isImpersonating = useAdminStore((state) =>
    state.tenantSlug === tenantSlug ? (state.impersonation?.active ?? false) : false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [logoError, setLogoError] = useState(false);

  // En veterinaria recepción no accede a la historia clínica.
  const mostrarHistorialClinico =
    requierePaciente(industria) && !(mostrarCarnetSalud && currentUser?.rol === 'recepcion');
  const isAdmin = currentUser?.rol === 'admin';
  const isEmpleado = currentUser?.rol === 'empleado';

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const roleLabel = currentUser
    ? currentUser.rol === 'admin'
      ? 'Administrador'
      : currentUser.rol === 'recepcion'
        ? 'Recepción'
        : terminologiaEmpleado
    : null;

  const hoyItems: NavItem[] = [
    { label: 'Agenda', href: `/${tenantSlug}/admin/agenda`, icon: Calendar },
    ...(isEmpleado
      ? [{ label: terminologiaAtencion.miEspacioLabel, href: `/${tenantSlug}/admin/mi-silla`, icon: miEspacioIcon }]
      : []),
    ...(isAdmin
      ? [{ label: 'Caja', href: `/${tenantSlug}/admin/caja`, icon: Wallet }]
      : []),
  ];

  const negocioItems: NavItem[] = [
    ...(isAdmin || isEmpleado
      ? [{ label: 'Clientes', href: `/${tenantSlug}/admin/clientes`, icon: UserCheck }]
      : []),
    ...(isAdmin
      ? [
          {
            label: `${terminologiaServicio}s`,
            href: `/${tenantSlug}/admin/servicios`,
            icon: servicioIcon,
          },
          { label: 'Productos', href: `/${tenantSlug}/admin/productos`, icon: Package },
          {
            label: `${terminologiaEmpleado}s`,
            href: `/${tenantSlug}/admin/empleados`,
            icon: Users,
          },
        ]
      : []),
    ...(mostrarCarnetSalud
      ? [
          {
            label: 'Pacientes',
            href: `/${tenantSlug}/admin/pacientes`,
            icon: PawPrint,
          },
        ]
      : []),
    ...(mostrarHistorialClinico
      ? [
          {
            label: 'Historial clínico',
            shortLabel: 'Historial',
            href: `/${tenantSlug}/admin/historial-clinico`,
            icon: Stethoscope,
          },
        ]
      : []),
  ];

  const adminItems: NavItem[] = isAdmin
    ? [
        { label: 'Reportes', href: `/${tenantSlug}/admin/reportes`, icon: BarChart3 },
        { label: 'Datos', href: `/${tenantSlug}/admin/datos`, icon: Database },
        {
          label: 'Configuración',
          href: `/${tenantSlug}/admin/configuracion`,
          icon: Settings,
        },
      ]
    : [];

  const navGroups: NavGroup[] = [
    { label: 'Hoy', items: hoyItems },
    ...(negocioItems.length > 0 ? [{ label: 'Negocio', items: negocioItems }] : []),
    ...(adminItems.length > 0 ? [{ label: 'Administración', items: adminItems }] : []),
  ];

  // Navegación inferior en móvil: lo principal por rol + botón "Más"
  const bottomPrimaryItems: NavItem[] = isAdmin
    ? mostrarCarnetSalud
      ? [
          { label: 'Agenda', href: `/${tenantSlug}/admin/agenda`, icon: Calendar },
          { label: 'Caja', href: `/${tenantSlug}/admin/caja`, icon: Wallet },
          { label: 'Pacientes', href: `/${tenantSlug}/admin/pacientes`, icon: PawPrint },
          { label: 'Clientes', href: `/${tenantSlug}/admin/clientes`, icon: UserCheck },
        ]
      : [
          { label: 'Agenda', href: `/${tenantSlug}/admin/agenda`, icon: Calendar },
          { label: 'Caja', href: `/${tenantSlug}/admin/caja`, icon: Wallet },
          { label: 'Clientes', href: `/${tenantSlug}/admin/clientes`, icon: UserCheck },
          { label: 'Reportes', href: `/${tenantSlug}/admin/reportes`, icon: BarChart3 },
        ]
    : isEmpleado
      ? [
          { label: terminologiaAtencion.miEspacioLabel, href: `/${tenantSlug}/admin/mi-silla`, icon: miEspacioIcon },
          { label: 'Agenda', href: `/${tenantSlug}/admin/agenda`, icon: Calendar },
          ...(!mostrarCarnetSalud && !mostrarHistorialClinico
            ? [{ label: 'Clientes', href: `/${tenantSlug}/admin/clientes`, icon: UserCheck }]
            : []),
          ...(mostrarCarnetSalud
            ? [
                {
                  label: 'Pacientes',
                  href: `/${tenantSlug}/admin/pacientes`,
                  icon: PawPrint,
                },
              ]
            : []),
          ...(mostrarHistorialClinico
            ? [
                {
                  label: 'Historial',
                  href: `/${tenantSlug}/admin/historial-clinico`,
                  icon: Stethoscope,
                },
              ]
            : []),
        ]
      : [
          { label: 'Agenda', href: `/${tenantSlug}/admin/agenda`, icon: Calendar },
          ...(mostrarCarnetSalud
            ? [
                {
                  label: 'Pacientes',
                  href: `/${tenantSlug}/admin/pacientes`,
                  icon: PawPrint,
                },
              ]
            : []),
          ...(mostrarHistorialClinico
            ? [
                {
                  label: 'Historial',
                  href: `/${tenantSlug}/admin/historial-clinico`,
                  icon: Stethoscope,
                },
              ]
            : []),
        ];

  const isRouteActive = (href: string) =>
    pathname === href || Boolean(pathname?.startsWith(`${href}/`));

  const isMoreActive =
    mobileOpen ||
    [...hoyItems, ...negocioItems, ...adminItems].some(
      (item) =>
        isRouteActive(item.href) &&
        !bottomPrimaryItems.some((primary) => primary.href === item.href),
    );

  const handleLogout = async () => {
    try {
      await fetchApi('/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar: igual limpiamos la sesión local y redirigimos.
    } finally {
      logoutStore();
      router.push(`/${tenantSlug}/admin/login`);
    }
  };

  const handleCopyLink = () => {
    const publicUrl = buildTenantPublicUrl(tenantSlug, '/reservar');
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(publicUrl);
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const brandMark = (
    <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs font-semibold shrink-0 overflow-hidden">
      {logoUrl && !logoError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt={nombreComercial}
          className="size-full object-cover"
          onError={() => setLogoError(true)}
        />
      ) : (
        <span>{getBusinessInitials(nombreComercial)}</span>
      )}
    </div>
  );

  const brandBlock = (
    <div className="px-4 pt-5 pb-4 flex items-center gap-2.5 min-w-0">
      {brandMark}
      <div className="flex flex-col min-w-0">
        <span className="text-sm font-semibold tracking-tight text-sidebar-foreground truncate">
          {nombreComercial}
        </span>
        {currentUser ? (
          <span className="text-xs text-muted-foreground truncate">
            {currentUser.nombreCompleto}
            {roleLabel ? ` · ${roleLabel}` : ''}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground truncate">Panel administrativo</span>
        )}
      </div>
    </div>
  );

  const renderNavGroups = (onNavigate?: () => void) => (
    <nav aria-label="Navegación principal" className="flex-1 px-3 py-1 space-y-5 overflow-y-auto">
      {navGroups.map((group) => (
        <div key={group.label} className="space-y-1">
          <div className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
            {group.label}
          </div>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(item.href);
              return (
                <button
                  key={item.href}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    router.push(item.href);
                    onNavigate?.();
                  }}
                  className={cn(
                    'w-full flex items-center gap-2.5 min-h-11 md:min-h-9 px-2.5 rounded-lg text-[13.5px] transition-colors border text-left cursor-pointer',
                    active
                      ? 'bg-card text-foreground font-semibold border-border shadow-2xs'
                      : 'border-transparent text-muted-foreground font-medium hover:bg-surface-hover hover:text-foreground',
                  )}
                >
                  <Icon
                    size={16}
                    className={cn('shrink-0', active ? 'text-primary' : 'text-outline')}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const renderFooter = (onNavigate?: () => void) => (
    <div className="px-3 py-3 border-t border-sidebar-border space-y-0.5">
      <button
        type="button"
        onClick={() => {
          handleCopyLink();
          onNavigate?.();
        }}
        className="w-full flex items-center gap-2.5 min-h-11 md:min-h-9 px-2.5 rounded-lg text-[13.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors text-left cursor-pointer"
      >
        {copiedLink ? (
          <Check size={16} className="shrink-0 text-success" aria-hidden="true" />
        ) : (
          <Link2 size={16} className="shrink-0 text-outline" aria-hidden="true" />
        )}
        <span className="truncate">
          {copiedLink ? '¡Link copiado!' : 'Link de reservas'}
        </span>
      </button>
      <button
        type="button"
        onClick={() => {
          void handleLogout();
          onNavigate?.();
        }}
        className="w-full flex items-center gap-2.5 min-h-11 md:min-h-9 px-2.5 rounded-lg text-[13.5px] font-medium text-muted-foreground hover:text-destructive hover:bg-destructive-soft transition-colors text-left cursor-pointer"
      >
        <LogOut size={16} className="shrink-0" aria-hidden="true" />
        <span>Cerrar sesión</span>
      </button>
    </div>
  );

  const gridColsClass = GRID_COLS_CLASS[bottomPrimaryItems.length + 1] ?? 'grid-cols-4';

  return (
    <>
      {/* Sidebar fijo — desktop (md+). Offset condicional cuando el banner de
          impersonación (fixed, min-h-10) está visible, para que nunca lo tape. */}
      <aside
        className={cn(
          'hidden md:flex flex-col fixed left-0 w-64 bg-sidebar border-r border-sidebar-border z-40',
          isImpersonating ? 'top-10 h-[calc(100vh-2.5rem)]' : 'top-0 h-screen',
        )}
      >
        {brandBlock}
        {renderNavGroups()}
        {renderFooter()}
      </aside>

      {/* Barra superior compacta en móvil (<md) con identidad del negocio */}
      <div
        className={cn(
          'flex md:hidden items-center justify-between gap-3 h-13 px-4 sticky z-40 bg-card/95 backdrop-blur-md border-b border-border',
          isImpersonating ? 'top-10' : 'top-0',
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {brandMark}
          <span className="text-sm font-semibold tracking-tight text-foreground truncate">
            {nombreComercial}
          </span>
        </div>
        {currentUser && (
          <span className="text-xs text-muted-foreground truncate max-w-[140px]">
            {currentUser.nombreCompleto}
          </span>
        )}
      </div>

      {/* Navegación inferior fija en móvil (<md): lo principal + "Más" */}
      <nav
        aria-label="Navegación móvil"
        className={cn(
          'md:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur-md border-t border-border px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] grid',
          gridColsClass,
        )}
      >
        {bottomPrimaryItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href) && !mobileOpen;
          return (
            <button
              key={item.href}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setMobileOpen(false);
                router.push(item.href);
              }}
              className={cn(
                'min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] transition-colors cursor-pointer',
                active
                  ? 'text-primary font-semibold'
                  : 'text-muted-foreground font-medium hover:text-foreground',
              )}
            >
              <Icon size={19} aria-hidden="true" />
              <span className="truncate max-w-full">{item.shortLabel ?? item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="mobile-more-drawer"
          onClick={() => setMobileOpen((prev) => !prev)}
          className={cn(
            'min-h-12 flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] transition-colors cursor-pointer',
            isMoreActive
              ? 'text-primary font-semibold'
              : 'text-muted-foreground font-medium hover:text-foreground',
          )}
        >
          <MoreHorizontal size={19} aria-hidden="true" />
          <span>Más</span>
        </button>
      </nav>

      {/* Hoja / Drawer de navegación completa ("Más") en móvil */}
      {mobileOpen && (
        <div
          id="mobile-more-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menú completo"
          className="md:hidden fixed inset-0 z-[60] flex"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className={cn(
              'relative flex flex-col w-72 max-w-[85vw] bg-sidebar border-r border-sidebar-border shadow-xl animate-in slide-in-from-left duration-200',
              isImpersonating ? 'mt-10 h-[calc(100dvh-2.5rem)]' : 'h-dvh',
            )}
          >
            <div className="flex items-center justify-between pr-2 border-b border-sidebar-border">
              {brandBlock}
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-hover hover:text-foreground shrink-0 cursor-pointer"
                aria-label="Cerrar menú"
                title="Cerrar menú"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {renderNavGroups(() => setMobileOpen(false))}
            {renderFooter(() => setMobileOpen(false))}
          </aside>
        </div>
      )}
    </>
  );
}
