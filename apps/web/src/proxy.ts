import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { resolveTenantSubdomain } from '@/lib/tenant-routing';

export function proxy(request: NextRequest) {
  const firstLabel = resolveTenantSubdomain(request.headers.get('host'));
  if (!firstLabel) {
    return NextResponse.next();
  }

  // El subdominio ES el slug del tenant, sin tabla de mapeo — [tenantSlug]
  // ya usa el slug crudo como segmento de ruta hoy. La existencia real del
  // tenant la valida [tenantSlug]/layout.tsx contra /tenants/publico/:slug,
  // el proxy no duplica esa llamada en cada request.
  //
  // Idempotencia: el panel de admin construye rutas absolutas con el slug
  // (`/${tenantSlug}/admin/...`, ver AdminHeader/useAdminAuth/admin/login) —
  // en un subdominio de tenant, cualquier `router.push`/`<Link>` a una de
  // esas rutas ya trae el slug puesto. Sin este guard, el rewrite lo
  // duplicaba (`/qa-test/qa-test/admin/agenda`) y todo el panel 404eaba
  // apenas se navegaba dentro de él. Si el path ya empieza con el slug, se
  // deja pasar tal cual.
  const pathname = request.nextUrl.pathname;
  if (pathname === `/${firstLabel}` || pathname.startsWith(`/${firstLabel}/`)) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = `/${firstLabel}${pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
