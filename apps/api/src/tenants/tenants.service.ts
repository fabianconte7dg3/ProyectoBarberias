import { Injectable, NotFoundException, Inject } from '@nestjs/common';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { sql, eq } from 'drizzle-orm';
import { rutaLogoArchivo } from '../usuarios/logo-imagen.util';

@Injectable()
export class TenantsService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  async findPublicBySlug(slug: string) {
    const tenantResult = await this.db.execute(
      sql`SELECT id FROM auth_get_tenant_by_slug(${slug})`,
    );
    const tenantId = tenantResult.rows[0]?.id as string;
    if (!tenantId) throw new NotFoundException('Negocio no encontrado');

    return runInTenantScope(this.db, tenantId, async (tx) => {
      const tenant = await tx.query.barberias.findFirst({
        where: eq(schema.barberias.id, tenantId),
        columns: {
          nombreComercial: true,
          slug: true,
          telefonoNegocio: true,
          colorPrimario: true,
          logoUrl: true,
          industria: true,
          terminologiaEmpleado: true,
          terminologiaServicio: true,
          terminologiaCliente: true,
          configCamposPersonalizados: true,
          configWidgetsDestacados: true,
          // Pausa de Auto-Servicio (ver matriz-permisos-y-bloqueos.md §2) — el frontend
          // la usa para mostrar el banner de "Reserva Pausada" en el portal público.
          killSwitchActivo: true,
        },
      });
      if (!tenant) throw new NotFoundException('Negocio no encontrado');

      // Si el negocio subió un archivo, tiene prioridad sobre el enlace externo:
      // `logoUrl` pasa a ser la ruta pública del archivo (con versión). La web la
      // completa con la URL pública de la API.
      const [logo] = await tx
        .select({ actualizadoAt: schema.barberiasLogos.actualizadoAt })
        .from(schema.barberiasLogos)
        .where(eq(schema.barberiasLogos.tenantId, tenantId))
        .limit(1);
      return logo
        ? {
            ...tenant,
            logoUrl: rutaLogoArchivo(tenant.slug, logo.actualizadoAt),
          }
        : tenant;
    });
  }

  /**
   * Logo subido por el negocio (lectura pública, sin sesión). Usa la función
   * SECURITY DEFINER `logo_negocio_publico`, que solo devuelve imagen, tipo y
   * fecha del negocio activo con ese slug.
   */
  async obtenerLogoPublico(slug: string): Promise<{
    imagen: Buffer;
    tipo: string;
    actualizadoAt: Date;
  } | null> {
    if (!slug || slug.length > 255) return null;
    const res = await this.db.execute<{
      imagen: Buffer;
      tipo: string;
      actualizado_at: Date;
    }>(
      sql`SELECT imagen, tipo, actualizado_at FROM logo_negocio_publico(${slug})`,
    );
    const fila = res.rows[0];
    if (!fila) return null;
    return {
      imagen: Buffer.from(fila.imagen),
      tipo: fila.tipo,
      actualizadoAt: new Date(fila.actualizado_at),
    };
  }

  /**
   * Hosts fijos de la plataforma (dominio raíz, www, api) — siempre válidos
   * para emisión de certificado, no representan un tenant. Derivados de
   * APP_DOMAIN (.env.production) — default volumetrixpa.com para no romper
   * el deploy real existente si alguna vez corre sin la env var seteada.
   */
  private static readonly HOSTS_FIJOS = (() => {
    const domain = process.env.APP_DOMAIN ?? 'volumetrixpa.com';
    return new Set([domain, `www.${domain}`, `api.${domain}`]);
  })();

  /**
   * Endpoint `ask` de Caddy on-demand TLS (Fase 4 — infraestructura/production/Caddyfile).
   * Caddy llama `GET ?domain=<host>` antes de emitir cada certificado; sin esta
   * validación, on-demand TLS emitiría un certificado para CUALQUIER hostname que
   * alguien apunte a la IP del servidor (abuso / agotamiento de rate limits de
   * Let's Encrypt). Solo autoriza los hosts fijos de la plataforma o un subdominio
   * cuyo primer label sea el slug de un tenant activo real.
   */
  async validarDominioParaTls(domain: string): Promise<boolean> {
    if (TenantsService.HOSTS_FIJOS.has(domain)) return true;

    const slug = domain.split('.')[0];
    const tenantResult = await this.db.execute(
      sql`SELECT id FROM auth_get_tenant_by_slug(${slug})`,
    );
    return Boolean(tenantResult.rows[0]?.id);
  }
}
