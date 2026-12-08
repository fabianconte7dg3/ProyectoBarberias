import { Injectable, BadRequestException } from '@nestjs/common';
import { TenantContext } from '../database/tenant/tenant-context';
import { transacciones, cierresDeCaja } from '../database/schema';
import { and, eq, gte, sql } from 'drizzle-orm';
import {
  formatFechaPanama,
  inicioDiaPanama,
} from '../common/utils/panama-time.util';
import { CerrarCajaDto } from './dto/cerrar-caja.dto';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class CajaService {
  constructor(private readonly auditService: AuditService) {}

  /**
   * Obtiene el balance esperado en efectivo para el día actual.
   * Para pagos en `efectivo`, incluye totalFacturado + propinaEmpleado (suma exacta en centavos).
   * Para pagos `mixto`, solo considera la parte declarada en efectivo (montoEfectivoIngresado).
   */
  async getBalanceDelDia() {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const hoy = inicioDiaPanama();

    // Obtenemos las transacciones de hoy en efectivo o mixto
    const txsDelDia = await db.query.transacciones.findMany({
      where: and(
        eq(transacciones.tenantId, tenantId),
        gte(transacciones.createdAt, hoy),
        sql`${transacciones.metodoPago} IN ('efectivo', 'mixto')`,
      ),
    });

    let ventasCentavos = 0;
    let propinasCentavos = 0;

    for (const tx of txsDelDia) {
      if (tx.metodoPago === 'efectivo') {
        ventasCentavos += Math.round(Number(tx.totalFacturado) * 100);
        propinasCentavos += Math.round(Number(tx.propinaEmpleado || 0) * 100);
      } else if (tx.metodoPago === 'mixto') {
        ventasCentavos += Math.round(
          Number(tx.montoEfectivoIngresado || 0) * 100,
        );
      }
    }

    const ventasEfectivo = ventasCentavos / 100;
    const propinasEfectivo = propinasCentavos / 100;
    const efectivoEsperado = (ventasCentavos + propinasCentavos) / 100;

    return {
      fecha: hoy,
      efectivoEsperado,
      ventasEfectivo,
      propinasEfectivo,
      cantidadTransaccionesEfectivo: txsDelDia.length,
    };
  }

  /**
   * Cierra la caja registrando el efectivo declarado y comparando con el esperado.
   */
  async cerrarCaja(
    usuarioId: string,
    dto: CerrarCajaDto,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    if (dto.efectivoDeclarado < 0) {
      throw new BadRequestException(
        'El efectivo declarado no puede ser negativo.',
      );
    }

    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const hoy = new Date(); // Usamos la fecha/hora actual del cierre

    const balance = await this.getBalanceDelDia();

    // Determinar estado de la caja en centavos enteros para evitar imprecisiones flotantes
    const esperadoCentavos = Math.round(balance.efectivoEsperado * 100);
    const declaradoCentavos = Math.round(dto.efectivoDeclarado * 100);
    const diferenciaCentavos = declaradoCentavos - esperadoCentavos;
    const diferencia = diferenciaCentavos / 100;

    let estado: 'cuadrado' | 'sobrante' | 'faltante' = 'cuadrado';
    if (diferenciaCentavos > 0) estado = 'sobrante';
    if (diferenciaCentavos < 0) estado = 'faltante';

    const [nuevoCierre] = await db
      .insert(cierresDeCaja)
      .values({
        tenantId,
        declaradoPorId: usuarioId,
        fechaCierre: formatFechaPanama(hoy), // date type en schema usa 'YYYY-MM-DD' de Panamá
        efectivoDeclarado: dto.efectivoDeclarado.toString(),
        efectivoEsperado: balance.efectivoEsperado.toString(),
        estado,
        notasAdmin: dto.notasAdmin,
      })
      .returning();

    // Log inmutable de auditoría para TODOS los cierres de caja (normal o descuadre)
    await this.auditService.logAction({
      tenantId,
      usuarioId,
      tablaAfectada: 'cierres_de_caja',
      registroId: nuevoCierre.id,
      accion: 'cierre_emergencia',
      payloadAntes: { esperado: balance.efectivoEsperado },
      payloadDespues: { declarado: dto.efectivoDeclarado, diferencia, estado },
      ipOrigen,
      userAgent,
    });

    return nuevoCierre;
  }
}
