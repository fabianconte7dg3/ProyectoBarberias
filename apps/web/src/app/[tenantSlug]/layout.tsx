import { cache, type ReactNode } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { API_URL } from '@/lib/api';
import { getTenantThemeVars } from '@/lib/color';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { resolverLogoUrl } from '@/lib/logo-negocio';
import { isValidTenantSlug } from '@/lib/tenant-routing';
import { TenantThemeSync } from './TenantThemeSync';

const DEFAULT_METADATA_DESCRIPTION =
  'Plataforma SaaS multi-industria para gestión de citas, caja y clientes.';

const MAX_CACHED_TENANTS = 500;
const lastKnownTenants = new Map<string, TenantPublica>();

function rememberTenant(slug: string, tenant: TenantPublica) {
  if (lastKnownTenants.size >= MAX_CACHED_TENANTS && !lastKnownTenants.has(slug)) {
    const oldestKey = lastKnownTenants.keys().next().value;
    if (oldestKey) lastKnownTenants.delete(oldestKey);
  }
  lastKnownTenants.set(slug, tenant);
}

function formatSlugFallbackName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildFallbackTenant(slug: string): TenantPublica {
  return {
    nombreComercial: formatSlugFallbackName(slug) || 'Volumetrix',
    slug,
    telefonoNegocio: null,
    colorPrimario: null,
    logoUrl: null,
    industria: 'general',
    terminologiaEmpleado: 'Profesional',
    terminologiaServicio: 'Servicio',
    terminologiaCliente: 'Cliente',
    configCamposPersonalizados: [],
    configWidgetsDestacados: [],
    killSwitchActivo: false,
  };
}

type TenantFetchResult =
  | { status: 'ok'; tenant: TenantPublica; isFallback?: boolean }
  | { status: 'not_found' }
  | { status: 'error' };

const getTenantConfig = cache(async (slug: string): Promise<TenantFetchResult> => {
  if (!isValidTenantSlug(slug)) {
    return { status: 'not_found' };
  }
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(3000)
        : undefined;
    const res = await fetch(`${process.env.INTERNAL_API_URL || API_URL}/tenants/publico/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });

    if (res.status === 404) {
      return { status: 'not_found' };
    }
    if (res.status === 429) {
      // Ante rate limit en SSR, no romper la página: reutilizar último perfil conocido o defaults seguros.
      const cached = lastKnownTenants.get(slug);
      return cached
        ? { status: 'ok', tenant: cached }
        : { status: 'ok', tenant: buildFallbackTenant(slug), isFallback: true };
    }
    if (!res.ok) {
      return { status: 'error' };
    }

    const datos = (await res.json()) as TenantPublica;
    // El logo subido llega como ruta relativa de la API; se completa con su URL pública.
    const tenant: TenantPublica = { ...datos, logoUrl: resolverLogoUrl(datos.logoUrl) };
    rememberTenant(slug, tenant);
    return { status: 'ok', tenant };
  } catch {
    return { status: 'error' };
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}): Promise<Metadata> {
  const { tenantSlug } = await params;
  const result = await getTenantConfig(tenantSlug);

  if (result.status !== 'ok' || result.isFallback) {
    return {
      title: 'Volumetrix',
      description: DEFAULT_METADATA_DESCRIPTION,
    };
  }

  const nombre = result.tenant.nombreComercial;
  return {
    title: {
      default: nombre,
      template: `%s · ${nombre}`,
    },
    description: `Agenda y gestión de citas en ${nombre} con Volumetrix.`,
  };
}

export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const result = await getTenantConfig(tenantSlug);

  if (result.status === 'not_found') {
    notFound();
  }

  if (result.status === 'error') {
    throw new Error('No se pudo cargar la información del negocio.');
  }

  const { tenant } = result;

  return (
    <div
      className="min-h-screen bg-background text-foreground w-full flex flex-col font-sans"
      style={getTenantThemeVars(tenant.colorPrimario)}
    >
      <TenantThemeSync key={tenant.slug} colorPrimario={tenant.colorPrimario} />
      <TenantProvider tenant={tenant}>{children}</TenantProvider>
    </div>
  );
}
