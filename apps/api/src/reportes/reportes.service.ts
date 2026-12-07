import { Injectable, BadRequestException } from '@nestjs/common';
import { TenantContext } from '../database/tenant/tenant-context';
import {
  citas,
  transacciones,
  usuarios,
  clientes,
  servicios,
  productos,
  detallesTransaccion,
  pacientes,
  notasClinicas,
} from '../database/schema';
import { and, eq, gte, lte, desc, sql, inArray, count } from 'drizzle-orm';
import {
  startOfMonth,
  endOfDay,
  differenceInDays,
  subDays,
  addDays,
  format,
} from 'date-fns';

const EMPLEADO_REPORTE_COLUMNS = {
  id: true,
  nombreCompleto: true,
  rol: true,
  porcentajeComision: true,
  porcentajeComisionProducto: true,
} as const;

@Injectable()
export class ReportesService {
  async getDashboardMetrics(desdeStr?: string, hastaStr?: string) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const desde = desdeStr
      ? new Date(`${desdeStr}T00:00:00`)
      : subDays(new Date(), 30);
    const hasta = hastaStr
      ? new Date(`${hastaStr}T23:59:59.999`)
      : endOfDay(new Date());

    if (differenceInDays(hasta, desde) > 365) {
      throw new BadRequestException(
        'El rango de fechas no puede exceder los 365 días.',
      );
    }

    // 1. Obtener todas las transacciones del período con sus detalles itemizados
    const txsPeriodo = await db.query.transacciones.findMany({
      where: and(
        eq(transacciones.tenantId, tenantId),
        gte(transacciones.createdAt, desde),
        lte(transacciones.createdAt, hasta),
      ),
      with: {
        cita: {
          columns: { id: true, empleadoId: true },
          with: {
            empleado: { columns: EMPLEADO_REPORTE_COLUMNS },
            servicio: true,
            cliente: true,
          },
        },
        detalles: {
          with: {
            servicio: true,
            producto: true,
            empleado: { columns: EMPLEADO_REPORTE_COLUMNS },
          },
        },
      },
    });

    let ingresosTotales = 0;
    let ingresosServicios = 0;
    let ingresosProductos = 0;
    const desgloseMetodosPago = { efectivo: 0, yappy: 0, mixto: 0 };

    const serviciosMap = new Map<
      string,
      {
        servicioId: string;
        nombre: string;
        totalCitas: number;
        totalRecaudado: number;
      }
    >();
    const productosMap = new Map<
      string,
      {
        productoId: string;
        nombre: string;
        totalVendidos: number;
        totalRecaudado: number;
      }
    >();
    const tendenciaDiariaMap = new Map<
      string,
      {
        fecha: string;
        label: string;
        servicios: number;
        productos: number;
        total: number;
      }
    >();

    // Inicializar mapa diario con todas las fechas del rango
    const curr = new Date(desde);
    while (curr <= hasta) {
      const ymd = format(curr, 'yyyy-MM-dd');
      const label = format(curr, 'd MMM');
      tendenciaDiariaMap.set(ymd, {
        fecha: ymd,
        label,
        servicios: 0,
        productos: 0,
        total: 0,
      });
      curr.setDate(curr.getDate() + 1);
    }

    for (const tx of txsPeriodo) {
      const monto = Number(tx.totalFacturado || 0);
      ingresosTotales += monto;
      if (tx.metodoPago === 'efectivo') desgloseMetodosPago.efectivo += monto;
      else if (tx.metodoPago === 'yappy') desgloseMetodosPago.yappy += monto;
      else if (tx.metodoPago === 'mixto') desgloseMetodosPago.mixto += monto;

      // Agregación de Tendencia Diaria
      const txFechaKey = format(new Date(tx.createdAt), 'yyyy-MM-dd');
      let puntoDiario = tendenciaDiariaMap.get(txFechaKey);
      if (!puntoDiario) {
        const label = format(new Date(tx.createdAt), 'd MMM');
        puntoDiario = {
          fecha: txFechaKey,
          label,
          servicios: 0,
          productos: 0,
          total: 0,
        };
        tendenciaDiariaMap.set(txFechaKey, puntoDiario);
      }
      puntoDiario.total += monto;

      // Agregación itemizada desde detallesTransaccion
      if (tx.detalles && tx.detalles.length > 0) {
        for (const det of tx.detalles) {
          const subtotalDet = Number(det.subtotal || 0);
          if (det.tipoItem === 'servicio') {
            ingresosServicios += subtotalDet;
            puntoDiario.servicios += subtotalDet;
            const sId = det.servicioId || tx.cita?.servicio?.id;
            const sNombre =
              det.servicio?.nombre || tx.cita?.servicio?.nombre || 'Servicio';
            if (sId) {
              const sStats = serviciosMap.get(sId) || {
                servicioId: sId,
                nombre: sNombre,
                totalCitas: 0,
                totalRecaudado: 0,
              };
              sStats.totalCitas += det.cantidad;
              sStats.totalRecaudado += subtotalDet;
              serviciosMap.set(sId, sStats);
            }
          } else if (det.tipoItem === 'producto') {
            ingresosProductos += subtotalDet;
            puntoDiario.productos += subtotalDet;
            const pId = det.productoId;
            const pNombre = det.producto?.nombre || 'Producto Retail';
            if (pId) {
              const pStats = productosMap.get(pId) || {
                productoId: pId,
                nombre: pNombre,
                totalVendidos: 0,
                totalRecaudado: 0,
              };
              pStats.totalVendidos += det.cantidad;
              pStats.totalRecaudado += subtotalDet;
              productosMap.set(pId, pStats);
            }
          }
        }
      } else {
        // Fallback para transacciones anteriores sin tabla de detalles
        ingresosServicios += monto;
        puntoDiario.servicios += monto;
        if (tx.cita && tx.cita.servicio) {
          const sId = tx.cita.servicio.id;
          const sNombre = tx.cita.servicio.nombre;
          const sStats = serviciosMap.get(sId) || {
            servicioId: sId,
            nombre: sNombre,
            totalCitas: 0,
            totalRecaudado: 0,
          };
          sStats.totalCitas += 1;
          sStats.totalRecaudado += monto;
          serviciosMap.set(sId, sStats);
        }
      }
    }

    // 2. Rendimiento y Comisiones por Empleado
    const staffEmpleados = await db.query.usuarios.findMany({
      where: and(
        eq(usuarios.tenantId, tenantId),
        inArray(usuarios.rol, ['empleado', 'admin']),
      ),
      columns: EMPLEADO_REPORTE_COLUMNS,
    });

    const rendimientoEmpleadosMap = new Map<
      string,
      {
        empleadoId: string;
        nombreCompleto: string;
        porcentajeComision: number;
        porcentajeComisionProducto: number;
        totalCitas: number;
        facturadoServicios: number;
        facturadoProductos: number;
        totalFacturado: number;
        comisionTotal: number;
        propinaTotal: number;
      }
    >();

    for (const b of staffEmpleados) {
      rendimientoEmpleadosMap.set(b.id, {
        empleadoId: b.id,
        nombreCompleto: b.nombreCompleto,
        porcentajeComision: Number(b.porcentajeComision || 0),
        porcentajeComisionProducto: Number(b.porcentajeComisionProducto || 0),
        totalCitas: 0,
        facturadoServicios: 0,
        facturadoProductos: 0,
        totalFacturado: 0,
        comisionTotal: 0,
        propinaTotal: 0,
      });
    }

    // Atribución línea por línea (detallesTransaccion), no por transacción completa: un
    // cobro grupal (Fase 2.2, ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §3)
    // puede cubrir citas de empleados distintos en una sola transacción. Cada línea trae
    // su propio empleadoId (con fallback a tx.cita?.empleadoId para transacciones legacy
    // previas a esta migración, donde detallesTransaccion.empleadoId es NULL).
    const citasContadasPorEmpleado = new Map<string, Set<string>>();

    for (const tx of txsPeriodo) {
      const propinaTx = Number(tx.propinaEmpleado || 0);
      const empleadosDeEstaTx = new Set<string>();

      if (tx.detalles && tx.detalles.length > 0) {
        for (const det of tx.detalles) {
          const bId = det.empleadoId || tx.cita?.empleadoId;
          if (!bId) continue;
          empleadosDeEstaTx.add(bId);

          let stats = rendimientoEmpleadosMap.get(bId);
          if (!stats) {
            const info = det.empleado || tx.cita?.empleado;
            if (!info) continue;
            stats = {
              empleadoId: bId,
              nombreCompleto: info.nombreCompleto,
              porcentajeComision: Number(info.porcentajeComision || 0),
              porcentajeComisionProducto: Number(
                info.porcentajeComisionProducto || 0,
              ),
              totalCitas: 0,
              facturadoServicios: 0,
              facturadoProductos: 0,
              totalFacturado: 0,
              comisionTotal: 0,
              propinaTotal: 0,
            };
            rendimientoEmpleadosMap.set(bId, stats);
          }

          const sub = Number(det.subtotal || 0);
          stats.totalFacturado += sub;
          stats.comisionTotal += Number(det.comisionAplicada || 0);
          if (det.tipoItem === 'servicio') {
            stats.facturadoServicios += sub;
            const cId = det.citaId || tx.citaId;
            if (cId) {
              let set = citasContadasPorEmpleado.get(bId);
              if (!set) {
                set = new Set();
                citasContadasPorEmpleado.set(bId, set);
              }
              set.add(cId);
            }
          } else if (det.tipoItem === 'producto') {
            stats.facturadoProductos += sub;
          }
        }
      } else if (tx.cita?.empleado) {
        // Fallback para transacciones anteriores sin tabla de detalles
        const bId = tx.cita.empleado.id;
        empleadosDeEstaTx.add(bId);
        const stats = rendimientoEmpleadosMap.get(bId);
        if (stats) {
          const montoTx = Number(tx.totalFacturado || 0);
          stats.totalFacturado += montoTx;
          stats.comisionTotal += Number(tx.comisionEmpleado || 0);
          stats.facturadoServicios += montoTx;
          let set = citasContadasPorEmpleado.get(bId);
          if (!set) {
            set = new Set();
            citasContadasPorEmpleado.set(bId, set);
          }
          set.add(tx.cita.id);
        }
      }

      // Propina: un solo empleado en la transacción → la recibe completa (comportamiento
      // sin cambios). Cobro grupal con varios empleados → se reparte en partes iguales; no
      // hay forma automática de saber a cuál de ellos iba dirigida.
      if (propinaTx > 0 && empleadosDeEstaTx.size > 0) {
        const propinaPorEmpleado = propinaTx / empleadosDeEstaTx.size;
        for (const bId of empleadosDeEstaTx) {
          const stats = rendimientoEmpleadosMap.get(bId);
          if (stats) stats.propinaTotal += propinaPorEmpleado;
        }
      }
    }

    for (const [bId, citasSet] of citasContadasPorEmpleado) {
      const stats = rendimientoEmpleadosMap.get(bId);
      if (stats) stats.totalCitas = citasSet.size;
    }

    // 3. Clientes con ausencias/strikes
    const clientesStrikes = await db.query.clientes.findMany({
      where: and(
        eq(clientes.tenantId, tenantId),
        gte(clientes.ausenciasStrikes, 1),
      ),
      orderBy: [desc(clientes.ausenciasStrikes)],
      limit: 10,
    });

    // 4. Catálogo completo de Productos y Alertas de Stock Bajo
    const todosProductos = await db.query.productos.findMany({
      where: and(eq(productos.tenantId, tenantId), eq(productos.activo, true)),
    });

    const productosStockBajoList = todosProductos.filter(
      (p: any) => p.stockActual <= p.stockMinimo,
    );

    const comparativaProductosStock = todosProductos.map((p: any) => {
      const vendidosStats = productosMap.get(p.id);
      return {
        productoId: p.id,
        nombre: p.nombre,
        unidadesVendidas: vendidosStats ? vendidosStats.totalVendidos : 0,
        stockActual: Number(p.stockActual || 0),
        stockMinimo: Number(p.stockMinimo || 0),
        totalRecaudado: vendidosStats ? vendidosStats.totalRecaudado : 0,
      };
    });

    const topServicios = Array.from(serviciosMap.values()).sort(
      (a, b) => b.totalRecaudado - a.totalRecaudado,
    );
    const topProductos = Array.from(productosMap.values()).sort(
      (a, b) => b.totalRecaudado - a.totalRecaudado,
    );
    const tendenciaDiaria = Array.from(tendenciaDiariaMap.values()).sort(
      (a, b) => a.fecha.localeCompare(b.fecha),
    );

    // 5. Métricas de vertical (widgets `pacientes_activos`/`revisiones_proximas` — solo
    // tienen datos en veterinaria/clínica, pero se calculan siempre: son 2 COUNT baratos
    // y así el widget no necesita un endpoint aparte, ver Plan_Multi_Industria_Fase4_
    // CombosGruposTemplates.md §1).
    const [{ total: pacientesActivosCount }] = await db
      .select({ total: count() })
      .from(pacientes)
      .where(eq(pacientes.activo, true));

    const en7Dias = addDays(new Date(), 7);
    const [{ total: proximasRevisionesCount }] = await db
      .select({ total: count() })
      .from(notasClinicas)
      .where(
        and(
          gte(
            notasClinicas.proximaRevisionEn,
            format(new Date(), 'yyyy-MM-dd'),
          ),
          lte(notasClinicas.proximaRevisionEn, format(en7Dias, 'yyyy-MM-dd')),
        ),
      );

    return {
      rangoFechas: { desde, hasta },
      ingresosTotales,
      ingresosServicios,
      ingresosProductos,
      totalTransacciones: txsPeriodo.length,
      desgloseMetodosPago,
      tendenciaDiaria,
      topServicios,
      topProductos,
      comparativaProductosStock,
      productosStockBajoCount: productosStockBajoList.length,
      productosStockBajoList: productosStockBajoList.map((p: any) => ({
        id: p.id,
        nombre: p.nombre,
        stockActual: p.stockActual,
        stockMinimo: p.stockMinimo,
      })),
      rendimientoEmpleados: Array.from(rendimientoEmpleadosMap.values()),
      pacientesActivosCount,
      proximasRevisionesCount,
      clientesStrikes: clientesStrikes.map((c: any) => ({
        id: c.id,
        nombreCompleto: c.nombreCompleto,
        telefonoWhatsapp: c.telefonoWhatsapp,
        strikesCount: c.ausenciasStrikes,
      })),
    };
  }

  async getMiDesempeno(
    empleadoId: string,
    desdeStr?: string,
    hastaStr?: string,
  ) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const desde = desdeStr
      ? new Date(`${desdeStr}T00:00:00`)
      : subDays(new Date(), 30);
    const hasta = hastaStr
      ? new Date(`${hastaStr}T23:59:59.999`)
      : endOfDay(new Date());

    const [empleado] = await db.query.usuarios.findMany({
      where: and(eq(usuarios.tenantId, tenantId), eq(usuarios.id, empleadoId)),
      columns: EMPLEADO_REPORTE_COLUMNS,
    });

    if (!empleado) {
      return {
        empleadoId: empleadoId || '',
        nombreCompleto: 'Staff',
        porcentajeComision: 0,
        porcentajeComisionProducto: 0,
        rangoFechas: { desde, hasta },
        totalCitas: 0,
        totalFacturado: 0,
        comisionServicios: 0,
        comisionProductos: 0,
        comisionTotal: 0,
        propinaTotal: 0,
        resumenDiario: [],
      };
    }

    const txsEmpleado = await db.query.transacciones.findMany({
      where: and(
        eq(transacciones.tenantId, tenantId),
        gte(transacciones.createdAt, desde),
        lte(transacciones.createdAt, hasta),
      ),
      with: {
        cita: {
          columns: { id: true, empleadoId: true },
          with: {
            empleado: { columns: EMPLEADO_REPORTE_COLUMNS },
            servicio: true,
            cliente: true,
          },
        },
        detalles: {
          with: {
            servicio: true,
            producto: true,
            empleado: { columns: EMPLEADO_REPORTE_COLUMNS },
          },
        },
      },
    });

    let totalCitas = 0;
    let totalFacturado = 0;
    let comisionTotal = 0;
    let comisionServicios = 0;
    let comisionProductos = 0;
    let propinaTotal = 0;

    const resumenDiarioMap = new Map<
      string,
      {
        fecha: string;
        label: string;
        citas: number;
        facturado: number;
        comision: number;
        propina: number;
      }
    >();

    // Inicializar días
    const curr = new Date(desde);
    while (curr <= hasta) {
      const ymd = format(curr, 'yyyy-MM-dd');
      const label = format(curr, 'd MMM');
      resumenDiarioMap.set(ymd, {
        fecha: ymd,
        label,
        citas: 0,
        facturado: 0,
        comision: 0,
        propina: 0,
      });
      curr.setDate(curr.getDate() + 1);
    }

    const esSoloPreneurODueno =
      empleado.rol === 'admin' ||
      Number(empleado.porcentajeComision || 0) === 0;

    for (const tx of txsEmpleado) {
      // Solo las líneas de ESTE empleado en la transacción — en un cobro grupal
      // multi-empleado cada quien ve únicamente su propio corte, nunca el total del
      // grupo (ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §3).
      const misLineas = (tx.detalles || []).filter(
        (det: any) => (det.empleadoId || tx.cita?.empleadoId) === empleadoId,
      );
      const esLegacySinDetalles =
        (!tx.detalles || tx.detalles.length === 0) &&
        tx.cita?.empleadoId === empleadoId;

      if (misLineas.length === 0 && !esLegacySinDetalles) continue;

      const montoTx = esLegacySinDetalles
        ? Number(tx.totalFacturado || 0)
        : misLineas.reduce(
            (s: number, d: any) => s + Number(d.subtotal || 0),
            0,
          );

      const comisionTx = esSoloPreneurODueno
        ? montoTx
        : esLegacySinDetalles
          ? Number(tx.comisionEmpleado || 0)
          : misLineas.reduce(
              (s: number, d: any) => s + Number(d.comisionAplicada || 0),
              0,
            );

      const empleadosDistintosEnTx = new Set(
        (tx.detalles || [])
          .map((d: any) => d.empleadoId || tx.cita?.empleadoId)
          .filter(Boolean),
      );
      const totalPropinaTx = Number(tx.propinaEmpleado || 0);
      const propinaTx =
        empleadosDistintosEnTx.size > 1
          ? totalPropinaTx / empleadosDistintosEnTx.size
          : totalPropinaTx;

      const citasEnEstaTx = new Set(
        misLineas
          .filter((d: any) => d.tipoItem === 'servicio')
          .map((d: any) => d.citaId || tx.citaId)
          .filter(Boolean),
      );
      totalCitas += citasEnEstaTx.size || (esLegacySinDetalles ? 1 : 0);
      totalFacturado += montoTx;
      comisionTotal += comisionTx;
      propinaTotal += propinaTx;

      const ymd = format(new Date(tx.createdAt), 'yyyy-MM-dd');
      let p = resumenDiarioMap.get(ymd);
      if (!p) {
        p = {
          fecha: ymd,
          label: format(new Date(tx.createdAt), 'd MMM'),
          citas: 0,
          facturado: 0,
          comision: 0,
          propina: 0,
        };
        resumenDiarioMap.set(ymd, p);
      }
      p.citas += citasEnEstaTx.size || (esLegacySinDetalles ? 1 : 0);
      p.facturado += montoTx;
      p.comision += comisionTx;
      p.propina += propinaTx;

      if (misLineas.length > 0) {
        for (const det of misLineas) {
          const comDet = esSoloPreneurODueno
            ? Number(det.subtotal || 0)
            : Number(det.comisionAplicada || 0);
          if (det.tipoItem === 'servicio') comisionServicios += comDet;
          else if (det.tipoItem === 'producto') comisionProductos += comDet;
        }
      } else {
        comisionServicios += comisionTx;
      }
    }

    // Filtrar solo los días que tienen actividad real (citas, facturado o propina > 0)
    const resumenDiarioFiltrado = Array.from(resumenDiarioMap.values())
      .filter(
        (d) =>
          d.citas > 0 || d.facturado > 0 || d.comision > 0 || d.propina > 0,
      )
      .sort((a, b) => b.fecha.localeCompare(a.fecha)); // Más reciente primero

    return {
      empleadoId: empleado.id,
      nombreCompleto: empleado.nombreCompleto,
      porcentajeComision: Number(empleado.porcentajeComision || 0),
      porcentajeComisionProducto: Number(
        empleado.porcentajeComisionProducto || 0,
      ),
      rangoFechas: { desde, hasta },
      totalCitas,
      totalFacturado,
      comisionServicios: esSoloPreneurODueno
        ? totalFacturado
        : comisionServicios,
      comisionProductos,
      comisionTotal: esSoloPreneurODueno ? totalFacturado : comisionTotal,
      propinaTotal,
      resumenDiario: resumenDiarioFiltrado,
    };
  }
}
