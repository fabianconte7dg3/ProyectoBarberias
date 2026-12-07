import {
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import * as crypto from 'crypto';
import { yappyConfig, citas, clientes } from '../database/schema';
import {
  TenantContext,
  type TenantDb,
} from '../database/tenant/tenant-context';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { IYappyPort, IYappyInitResponse } from './adapters/yappy.port';
import { YappyManualAdapter } from './adapters/yappy-manual.adapter';
import { YappyComercialAdapter } from './adapters/yappy-comercial.adapter';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { DgiService } from '../dgi/dgi.service';

const ENCRYPTION_KEY =
  process.env.APP_SECRET || '12345678901234567890123456789012'; // 32 bytes

function decrypt(text: string) {
  const textParts = text.split(':');
  const iv = Buffer.from(textParts.shift()!, 'hex');
  const encryptedText = Buffer.from(textParts.join(':'), 'hex');
  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    Buffer.from(ENCRYPTION_KEY),
    iv,
  );
  let decrypted = decipher.update(encryptedText);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString();
}

@Injectable()
export class YappyService {
  constructor(private readonly dgiService: DgiService) {}

  /**
   * Resuelve qué adaptador de Yappy usar basado en la configuración del tenant
   */
  async getAdapter(tenantId: string, db?: TenantDb): Promise<IYappyPort> {
    const currentDb = db || TenantContext.getDb();
    const config = await currentDb.query.yappyConfig.findFirst({
      where: eq(yappyConfig.tenantId, tenantId),
    });

    if (!config) {
      // Fallback a manual si no hay configuración
      return new YappyManualAdapter('NO_CONFIG');
    }

    if (config.modo === 'manual') {
      return new YappyManualAdapter(config.numeroPersonal || '');
    } else {
      // Comercial
      if (!config.merchantId || !config.secretKeyCifrada) {
        throw new InternalServerErrorException(
          'Configuración de Yappy Comercial incompleta',
        );
      }

      let secretKey: string;
      try {
        secretKey = decrypt(config.secretKeyCifrada);
      } catch {
        throw new InternalServerErrorException(
          'Error descifrando la llave secreta de Yappy',
        );
      }

      const domain = process.env.APP_DOMAIN || 'https://midominio.com';

      return new YappyComercialAdapter(config.merchantId, secretKey, domain);
    }
  }

  /**
   * Inicia el pago obteniendo el adaptador correcto
   */
  async initiatePayment(
    tenantId: string,
    orderId: string,
    monto: number,
  ): Promise<IYappyInitResponse> {
    const adapter = await this.getAdapter(tenantId);
    return adapter.initiatePayment(orderId, monto);
  }

  /**
   * Valida el hash HMAC-SHA256 del IPN de Yappy
   * Status: E (Ejecutado), R (Rechazado), C (Cancelado)
   */
  async processIpn(
    orderId: string,
    status: string,
    hash: string,
    domain: string,
    db: NodePgDatabase<typeof schema>,
  ) {
    // Buscamos el tenant por SECURITY DEFINER
    const result = await db.execute<{ tenant_id: string | null }>(
      sql`SELECT get_tenant_for_yappy_order(${orderId}) as tenant_id`,
    );
    const tenantId = result.rows[0]?.tenant_id;

    if (!tenantId) {
      throw new UnauthorizedException('Orden no encontrada');
    }

    // Todo se ejecuta dentro del scope del tenant para que RLS permita leer config y transacciones
    const claimedTx = await runInTenantScope(db, tenantId, async (tenantDb) => {
      // Buscamos la config del tenant
      const config = await tenantDb.query.yappyConfig.findFirst({
        where: eq(yappyConfig.tenantId, tenantId),
      });

      if (!config || config.modo !== 'comercial' || !config.secretKeyCifrada) {
        throw new UnauthorizedException(
          'Configuración Yappy inválida para este tenant',
        );
      }

      // Descifrar la llave para verificar el hash
      let secretKey: string;
      try {
        secretKey = decrypt(config.secretKeyCifrada);
      } catch {
        throw new InternalServerErrorException(
          'Error descifrando la llave secreta',
        );
      }

      // Generar hash HMAC-SHA256 esperado
      const dataToHash = `${orderId}${status}${domain}`;
      const expectedHash = crypto
        .createHmac('sha256', secretKey)
        .update(dataToHash)
        .digest('hex');

      if (hash !== expectedHash) {
        throw new UnauthorizedException('Hash inválido');
      }

      if (status === 'E') {
        // Reclamo atómico dentro de la misma transacción: bloquea webhooks IPN
        // concurrentes para el mismo orderId y permite reintentar si algo falla
        // antes del commit (la transacción hace rollback).
        const [claimed] = await tenantDb
          .update(schema.transacciones)
          .set({
            yappyWebhookReceivedAt: new Date(),
            yappyWebhookPayload: { orderId, status, hash, domain },
          })
          .where(
            and(
              eq(schema.transacciones.yappyOrderId, orderId),
              eq(schema.transacciones.tenantId, tenantId),
              isNull(schema.transacciones.yappyWebhookReceivedAt),
            ),
          )
          .returning();

        if (!claimed) return null;

        console.log(`Pago Yappy ${orderId} exitoso`);

        // Marcar cita(s) como completada(s) y acumular asistencias/gasto del cliente
        if (claimed.citaId) {
          const [citaActualizada] = await tenantDb
            .update(citas)
            .set({ estado: 'completada' })
            .where(
              and(
                eq(citas.id, claimed.citaId),
                eq(citas.tenantId, tenantId),
                ne(citas.estado, 'completada'),
              ),
            )
            .returning({ id: citas.id, clienteId: citas.clienteId });

          if (citaActualizada?.clienteId) {
            await tenantDb
              .update(clientes)
              .set({
                totalAsistencias: sql`${clientes.totalAsistencias} + 1`,
                totalGastado: sql`${clientes.totalGastado} + ${Number(claimed.totalFacturado || 0).toFixed(2)}`,
              })
              .where(
                and(
                  eq(clientes.id, citaActualizada.clienteId),
                  eq(clientes.tenantId, tenantId),
                ),
              );
          }
        } else if (claimed.grupoReservaId) {
          const pendientes = await tenantDb
            .update(citas)
            .set({ estado: 'completada' })
            .where(
              and(
                eq(citas.grupoReservaId, claimed.grupoReservaId),
                eq(citas.tenantId, tenantId),
                ne(citas.estado, 'completada'),
              ),
            )
            .returning({ id: citas.id, clienteId: citas.clienteId });

          if (pendientes.length > 0) {
            const detallesGrupo =
              (await tenantDb.query.detallesTransaccion?.findMany({
                where: and(
                  eq(schema.detallesTransaccion.transaccionId, claimed.id),
                  eq(schema.detallesTransaccion.tenantId, tenantId),
                ),
                columns: { citaId: true, subtotal: true },
              })) ?? [];

            const clientePorCitaId = new Map<string, string>();
            const totalesPorCliente = new Map<
              string,
              { asistencias: number; gastado: number }
            >();
            for (const c of pendientes) {
              if (!c.clienteId) continue;
              clientePorCitaId.set(c.id, c.clienteId);
              const actual = totalesPorCliente.get(c.clienteId) ?? {
                asistencias: 0,
                gastado: 0,
              };
              actual.asistencias += 1;
              totalesPorCliente.set(c.clienteId, actual);
            }
            for (const det of detallesGrupo) {
              if (!det.citaId) continue;
              const clienteId = clientePorCitaId.get(det.citaId);
              if (!clienteId) continue;
              const actual = totalesPorCliente.get(clienteId);
              if (actual) {
                actual.gastado += Number(det.subtotal || 0);
              }
            }
            for (const [
              clienteId,
              { asistencias, gastado },
            ] of totalesPorCliente) {
              if (asistencias <= 0 && gastado <= 0) continue;
              await tenantDb
                .update(clientes)
                .set({
                  totalAsistencias: sql`${clientes.totalAsistencias} + ${asistencias}`,
                  totalGastado: sql`${clientes.totalGastado} + ${gastado.toFixed(2)}`,
                })
                .where(
                  and(
                    eq(clientes.id, clienteId),
                    eq(clientes.tenantId, tenantId),
                  ),
                );
            }
          }
        }

        return claimed;
      }

      if (status === 'R' || status === 'C' || status === 'X') {
        console.log(`Pago Yappy ${orderId} falló con estado: ${status}`);

        const txInfo = await tenantDb.query.transacciones.findFirst({
          where: and(
            eq(schema.transacciones.yappyOrderId, orderId),
            eq(schema.transacciones.tenantId, tenantId),
          ),
        });

        // Marcar cita como pendiente otra vez o dejarla en estado previo si Yappy falló.
        // Asumiendo que la cita no se completó, la devolvemos a "programada" si estaba en algún estado intermedio,
        // o la cancelamos si expiró (X). Por simplicidad, si fue cancelada por usuario (C) o expiró (X)
        // se puede liberar el turno:
        if ((status === 'C' || status === 'X') && txInfo?.citaId) {
          await tenantDb
            .update(citas)
            .set({ estado: 'cancelada' })
            .where(
              and(eq(citas.id, txInfo.citaId), eq(citas.tenantId, tenantId)),
            );
        }

        // Podríamos también tener un campo estado en transacciones, pero como no lo tenemos en el schema actual,
        // al menos revertimos la cita.
      } else {
        console.warn(`Estado Yappy desconocido: ${status}`);
      }

      return null;
    });

    if (claimedTx) {
      // Emitir factura DGI una vez confirmada la transacción del webhook
      this.dgiService
        .emitirFacturaAsync(
          claimedTx.tenantId,
          claimedTx.id,
          claimedTx.totalFacturado,
          claimedTx.rucCliente,
          claimedTx.nombreFiscalCliente,
        )
        .catch((err) =>
          console.error('Error al emitir factura a DGI desde Yappy IPN:', err),
        );
    }

    return { success: true };
  }
}
