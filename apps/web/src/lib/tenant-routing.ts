/**
 * Formato de slug de negocio aceptado por la API al registrar/crear tenants
 * (ver RegisterBarberiaDto: solo minúsculas, números y guiones).
 */
export const TENANT_SLUG_REGEX = /^[a-z0-9-]+$/;

/**
 * Subdominios que NUNCA se interpretan como slug de tenant. `www`, `super-admin`
 * y el dominio raíz sirven la landing/super-admin sin reescribir; `api`/`admin`
 * se excluyen como defensa en profundidad.
 */
export const RESERVED_SUBDOMAINS = new Set(['www', 'api', 'admin', 'super-admin']);

function normalizeRootHost(raw: string | undefined): string | null {
  const cleaned = (raw ?? '').split(':')[0].trim().toLowerCase().replace(/\.$/, '');
  return cleaned || null;
}

/**
 * Dominios raíz conocidos (sin subdominio) — dev local (`localhost`), producción
 * (`volumetrixpa.com`) y `NEXT_PUBLIC_ROOT_HOST` opcional (staging / APP_DOMAIN).
 */
export const ROOT_HOSTS = new Set(
  ['localhost', 'volumetrixpa.com', normalizeRootHost(process.env.NEXT_PUBLIC_ROOT_HOST)].filter(
    Boolean,
  ) as string[],
);

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isIpHostname(hostname: string): boolean {
  return IPV4_REGEX.test(hostname) || hostname.includes(':') || hostname.includes('[');
}

export function isValidTenantSlug(slug: string | null | undefined): slug is string {
  return typeof slug === 'string' && TENANT_SLUG_REGEX.test(slug);
}

function getKnownRootHosts(): Set<string> {
  const runtimeRoot = normalizeRootHost(process.env.NEXT_PUBLIC_ROOT_HOST);
  if (!runtimeRoot || ROOT_HOSTS.has(runtimeRoot)) {
    return ROOT_HOSTS;
  }
  return new Set([...ROOT_HOSTS, runtimeRoot]);
}

/**
 * Extrae el slug del tenant si el header `Host` corresponde a un subdominio válido
 * de alguno de los dominios raíz conocidos (incluido `*.localhost` en desarrollo),
 * o `null` si es un dominio raíz, un host desconocido, una IP o un subdominio reservado.
 */
export function resolveTenantSubdomain(host: string | null | undefined): string | null {
  const raw = (host ?? '').trim();
  if (!raw || raw.startsWith('[')) {
    return null;
  }
  const colonIdx = raw.indexOf(':');
  if (colonIdx !== -1 && raw.indexOf(':', colonIdx + 1) !== -1) {
    return null;
  }

  const hostname = (colonIdx === -1 ? raw : raw.slice(0, colonIdx))
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (!hostname || isIpHostname(hostname)) {
    return null;
  }

  const rootHosts = getKnownRootHosts();
  if (rootHosts.has(hostname)) {
    return null;
  }

  for (const rootHost of rootHosts) {
    const suffix = `.${rootHost}`;
    if (!hostname.endsWith(suffix)) {
      continue;
    }
    const prefix = hostname.slice(0, -suffix.length);
    if (isValidTenantSlug(prefix) && !RESERVED_SUBDOMAINS.has(prefix)) {
      return prefix;
    }
  }

  return null;
}

/**
 * Calcula la ruta de destino para `reservar` respetando si la petición llegó
 * por subdominio (`<slug>.dominio`) o por path (`/<slug>`). Devuelve `null` si
 * el slug no cumple el formato válido (evita open redirects como `/%2Fevil.com`).
 */
export function getTenantReservarPath(
  tenantSlug: string,
  host: string | null | undefined,
): string | null {
  if (!isValidTenantSlug(tenantSlug)) {
    return null;
  }
  const subdomain = resolveTenantSubdomain(host);
  if (subdomain && subdomain === tenantSlug) {
    return '/reservar';
  }
  return `/${tenantSlug}/reservar`;
}
