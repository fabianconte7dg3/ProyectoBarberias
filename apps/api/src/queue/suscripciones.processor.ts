import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Inject, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { eq, sql } from 'drizzle-orm';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { AuditService } from '../audit/audit.service';

/**
 * Barrido diario de suscripciones de prueba vencidas.
 *
 * La prueba de 30 días sin tarjeta (Estrategia_Precios.md §2) necesita algo que la
 * cierre: sin esto, un tenant que nunca paga se queda operando gratis para siempre,
 * porque `estado` sigue en 'activo' y nadie lo revisa a mano.
 *
 * Sólo toca tenants que cumplen las tres condiciones a la vez: prueba vencida, sin
 * pago confirmado (`esPagante = false`) y todavía en 'activo'. Un tenant ya suspendido
 * o cancelado no se re-procesa, y uno pagante nunca entra al barrido.
 *
 * El listado sale de `get_trials_vencidos()` (SECURITY DEFINER) y no de un SELECT normal
 * porque este barrido es global: la API se conecta como `app_user` y `barberias` tiene RLS
 * forzado con `id = current_tenant_id()`, así que sin ningún tenant en contexto la consulta
 * devuelve 0 filas **en silencio** — el job parecería correr bien sin suspender a nadie
 * (pasó exactamente eso en la primera versión). El UPDATE sí va tenant por tenant dentro de
 * `runInTenantScope`, con RLS activo, igual que el resto del código.
 *
 * Suspende con `estado = 'suspendido_pago'`, que es reversible desde la consola
 * SuperAdmin (marcar como pagante lo reactiva) y NO borra ningún dato: el negocio
 * recupera todo intacto si paga tarde.
 */
@Processor('SUSCRIPCIONES_QUEUE')
@Injectable()
export class SuscripcionesProcessor extends WorkerHost {
  private readonly logger = new Logger(SuscripcionesProcessor.name);

  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly auditService: AuditService,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.log(
      `Barriendo suscripciones de prueba vencidas (Job: ${job.id || job.name})...`,
    );

    try {
      const res = await this.db.execute(
        sql`SELECT * FROM get_trials_vencidos()`,
      );
      const vencidos = res.rows as Array<{
        id: string;
        slug: string;
        trial_termina_en: Date;
      }>;

      if (vencidos.length === 0) {
        this.logger.log('Sin pruebas vencidas por suspender.');
        return { suspendidos: 0 };
      }

      // Una alerta por tenant, no una sola agregada: la consola SuperAdmin las lista
      // individualmente y cada una es una conversión perdida que alguien debería mirar.
      for (const tenant of vencidos) {
        await runInTenantScope(this.db, tenant.id, async (tx) => {
          await tx
            .update(schema.barberias)
            .set({ estado: 'suspendido_pago' })
            .where(eq(schema.barberias.id, tenant.id));

          await tx.insert(schema.alertasSeguridad).values({
            tenantId: tenant.id,
            tipo: 'trial_vencido',
            nivel: 'warning',
            mensaje: `Prueba gratis vencida sin pago: "${tenant.slug}" fue suspendido automáticamente.`,
            metadatos: {
              slug: tenant.slug,
              trialTerminaEn: new Date(tenant.trial_termina_en).toISOString(),
              suspendidoEn: new Date().toISOString(),
            },
          });
        });

        await this.auditService.logAction({
          tenantId: tenant.id,
          tablaAfectada: 'barberias',
          registroId: tenant.id,
          accion: 'suspender_trial_vencido',
          payloadAntes: { estado: 'activo', esPagante: false },
          payloadDespues: { estado: 'suspendido_pago' },
          ipOrigen: 'sistema',
          userAgent: 'SuscripcionesProcessor',
        });
      }

      this.logger.warn(
        `${vencidos.length} tenant(s) suspendido(s) por prueba vencida: ${vencidos.map((t) => t.slug).join(', ')}`,
      );
      return { suspendidos: vencidos.length };
    } catch (err) {
      this.logger.error(
        'Error barriendo suscripciones de prueba vencidas:',
        err,
      );
      throw err;
    }
  }
}
