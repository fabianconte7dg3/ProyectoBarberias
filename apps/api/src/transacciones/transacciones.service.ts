import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import {
  TenantContext,
  type TenantDb,
} from '../database/tenant/tenant-context';
import {
  citas,
  clientes,
  transacciones,
  usuarios,
  detallesTransaccion,
  servicios,
  combos,
  comboServicios,
} from '../database/schema';
import { eq, and, inArray, desc, sql, ne } from 'drizzle-orm';
import { CobrarCitaDto } from './dto/cobrar-cita.dto';
import { YappyService } from '../yappy/yappy.service';
import type { IYappyInitResponse } from '../yappy/adapters/yappy.port';
import { DgiService } from '../dgi/dgi.service';
import { ProductosService } from '../productos/productos.service';
import * as crypto from 'crypto';
import type { RequestUser } from '../common/types/authenticated-request.type';

type LineaDetalle = {
  tipoItem: 'servicio' | 'producto';
  servicioId?: string;
  productoId?: string;
  citaId?: string;
  empleadoId?: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  comisionAplicada: number;
};

type EmpleadoCobro = {
  id: string;
  nombreCompleto: string;
  porcentajeComision: string | null;
  porcentajeComisionProducto: string | null;
};

type CitaParaCobro = typeof citas.$inferSelect & {
  empleado: EmpleadoCobro | null;
  servicio: typeof servicios.$inferSelect | null;
  combo:
    | (typeof combos.$inferSelect & {
        servicios: Array<
          typeof comboServicios.$inferSelect & {
            servicio: typeof servicios.$inferSelect;
          }
        >;
      })
    | null;
};

export type CobroResult = typeof transacciones.$inferSelect & {
  idempotent?: boolean;
  yappyData?: IYappyInitResponse | null;
  detalles: Array<typeof detallesTransaccion.$inferSelect> | LineaDetalle[];
};

const EMPLEADO_COBRO_COLUMNS = {
  id: true,
  nombreCompleto: true,
  porcentajeComision: true,
  porcentajeComisionProducto: true,
} as const;

const EMPLEADO_HISTORIAL_COLUMNS = {
  id: true,
  nombreCompleto: true,
  rol: true,
} as const;

const CITA_HISTORIAL_COLUMNS = {
  id: true,
  tenantId: true,
  clienteId: true,
  empleadoId: true,
  servicioId: true,
  comboId: true,
  pacienteId: true,
  grupoReservaId: true,
  inicioEstimado: true,
  finEstimado: true,
  inicioReal: true,
  finReal: true,
  origen: true,
  estado: true,
  notas: true,
  confirmada: true,
  confirmacionSolicitadaEn: true,
  createdAt: true,
} as const;

@Injectable()
export class TransaccionesService {
  constructor(
    private readonly yappyService: YappyService,
    private readonly dgiService: DgiService,
    private readonly productosService: ProductosService,
  ) {}

  /**
   * Construye las líneas de detalle de servicio para una cita ya cargada (con sus
   * relaciones servicio/combo.servicios.servicio) y su empleado asignado. Un combo
   * genera una línea por cada servicio interno ("bundle rastreado" — ver
   * Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §2); una cita normal genera
   * una sola línea. citaId/empleadoId se etiquetan siempre, no solo en cobro grupal,
   * para poder deduplicar citas de combo y atribuir comisión en reportes.service.ts.
   */
  private construirLineasDeCita(
    cita: CitaParaCobro,
    empleado: EmpleadoCobro | null,
  ): LineaDetalle[] {
    const pctServicio = Number(empleado?.porcentajeComision || 0);

    if (cita.comboId) {
      if (
        !cita.combo ||
        !cita.combo.servicios ||
        cita.combo.servicios.length === 0
      ) {
        throw new NotFoundException(
          'El combo de esta cita ya no existe o no tiene servicios configurados.',
        );
      }
      return cita.combo.servicios.map((cs) => {
        const precio = Number(cs.precioAsignado);
        return {
          tipoItem: 'servicio' as const,
          servicioId: cs.servicioId,
          citaId: cita.id,
          empleadoId: empleado?.id,
          cantidad: 1,
          precioUnitario: precio,
          subtotal: precio,
          comisionAplicada: (precio * pctServicio) / 100,
        };
      });
    }

    const precio = Number(cita.servicio?.precioBase || 0);
    return [
      {
        tipoItem: 'servicio' as const,
        servicioId: cita.servicio?.id,
        citaId: cita.id,
        empleadoId: empleado?.id,
        cantidad: 1,
        precioUnitario: precio,
        subtotal: precio,
        comisionAplicada: (precio * pctServicio) / 100,
      },
    ];
  }

  private validarMontosNoNegativos(dto: CobrarCitaDto) {
    if (
      (dto.montoEfectivoIngresado !== undefined &&
        dto.montoEfectivoIngresado < 0) ||
      (dto.propinaEmpleado !== undefined && dto.propinaEmpleado < 0)
    ) {
      throw new BadRequestException(
        'Los montos monetarios no pueden ser negativos.',
      );
    }
  }

  private validarCobroMixto(dto: CobrarCitaDto, totalFacturado: number) {
    if (dto.metodoPago !== 'mixto') return;

    const totalCobroCentavos =
      Math.round(totalFacturado * 100) +
      Math.round((dto.propinaEmpleado ?? 0) * 100);
    const efectivoCentavos =
      dto.montoEfectivoIngresado !== undefined &&
      dto.montoEfectivoIngresado !== null
        ? Math.round(dto.montoEfectivoIngresado * 100)
        : 0;

    if (efectivoCentavos <= 0 || efectivoCentavos >= totalCobroCentavos) {
      throw new BadRequestException(
        'En pago mixto, la parte en efectivo debe ser mayor a 0 y menor al total combinado (incluyendo propina).',
      );
    }
  }

  private calcularMontoYappy(
    totalFacturado: number,
    propinaEmpleado?: number,
  ): number {
    const centavos =
      Math.round(totalFacturado * 100) +
      Math.round((propinaEmpleado ?? 0) * 100);
    return centavos / 100;
  }

  async cobrarCita(
    citaId: string | null,
    dto: CobrarCitaDto,
    user?: RequestUser,
  ): Promise<CobroResult> {
    this.validarMontosNoNegativos(dto);

    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const idempotencyKey =
      dto.idempotencyKey || `tx_${citaId || 'mostrador'}_${Date.now()}`;

    // 1. Verificación de Idempotencia por idempotencyKey
    const txExistenteKey = await db.query.transacciones.findFirst({
      where: and(
        eq(transacciones.tenantId, tenantId),
        eq(transacciones.idempotencyKey, idempotencyKey),
      ),
      with: {
        detalles: true,
      },
    });

    if (txExistenteKey) {
      // Idempotencia: Devolver la transacción ya procesada sin cobrar ni descontar stock dos veces
      return {
        ...txExistenteKey,
        idempotent: true,
      };
    }

    let cita: CitaParaCobro | null = null;
    let empleado: EmpleadoCobro | null = null;

    // 2. Procesar Cita (si aplica)
    if (citaId) {
      await db
        .select({ id: citas.id })
        .from(citas)
        .where(and(eq(citas.id, citaId), eq(citas.tenantId, tenantId)))
        .for('update');

      if (dto.idempotencyKey) {
        const txExistentePostLock = await db.query.transacciones.findFirst({
          where: and(
            eq(transacciones.tenantId, tenantId),
            eq(transacciones.idempotencyKey, idempotencyKey),
          ),
          with: {
            detalles: true,
          },
        });
        if (txExistentePostLock) {
          return {
            ...txExistentePostLock,
            idempotent: true,
          };
        }
      }

      const citaEncontrada = await db.query.citas.findFirst({
        where: and(eq(citas.id, citaId), eq(citas.tenantId, tenantId)),
        with: {
          empleado: { columns: EMPLEADO_COBRO_COLUMNS },
          servicio: true,
          combo: { with: { servicios: { with: { servicio: true } } } },
        },
      });

      if (!citaEncontrada) {
        throw new NotFoundException('Cita no encontrada');
      }

      cita = citaEncontrada;

      if (user && user.rol === 'empleado' && cita.empleadoId !== user.userId) {
        throw new ForbiddenException(
          'No tienes permisos para cobrar citas asignadas a otro empleado.',
        );
      }

      if (cita.estado === 'completada' || cita.estado === 'cancelada') {
        throw new ConflictException(
          `Esta cita ya fue procesada o cancelada (Estado: ${cita.estado}).`,
        );
      }

      const txExistenteCita = await db.query.transacciones.findFirst({
        where: and(
          eq(transacciones.tenantId, tenantId),
          eq(transacciones.citaId, citaId),
        ),
      });

      if (txExistenteCita) {
        throw new ConflictException(
          'Ya existe un cobro registrado para esta cita.',
        );
      }

      if (cita.grupoReservaId) {
        const txExistenteGrupo = await db.query.transacciones.findFirst({
          where: and(
            eq(transacciones.tenantId, tenantId),
            eq(transacciones.grupoReservaId, cita.grupoReservaId),
          ),
        });
        if (txExistenteGrupo) {
          throw new ConflictException(
            'Ya existe un cobro grupal registrado para esta cita.',
          );
        }
      }

      const detalleExistenteCita =
        await db.query.detallesTransaccion?.findFirst({
          where: and(
            eq(detallesTransaccion.tenantId, tenantId),
            eq(detallesTransaccion.citaId, citaId),
          ),
        });
      if (detalleExistenteCita) {
        throw new ConflictException(
          'Ya existe un cobro registrado para esta cita.',
        );
      }

      empleado = cita.empleado;
    }

    if (dto.empleadoId) {
      // Validar que cualquier empleadoId recibido pertenezca al tenant actual y esté activo
      const empleadoVendedor = await db.query.usuarios.findFirst({
        where: and(
          eq(usuarios.id, dto.empleadoId),
          eq(usuarios.tenantId, tenantId),
          eq(usuarios.activo, true),
        ),
        columns: EMPLEADO_COBRO_COLUMNS,
      });
      if (!empleadoVendedor) {
        throw new NotFoundException('Empleado no encontrado o inactivo.');
      }
      if (!citaId) {
        empleado = empleadoVendedor;
      }
    }

    // 3. Procesar Productos Adicionales (Descuento atómico de stock)
    const lineasDetalle: LineaDetalle[] = [];

    if (cita) {
      lineasDetalle.push(...this.construirLineasDeCita(cita, empleado));
    }

    if (dto.productosAdicionales && dto.productosAdicionales.length > 0) {
      for (const item of dto.productosAdicionales) {
        // Descuento atómico de stock (lanza BadRequestException si no hay stock)
        const prod = await this.productosService.descontarStockAtomico(
          item.productoId,
          item.cantidad,
          db,
        );

        const precioUnitario = Number(prod.precio_venta || 0);
        const subtotalProd = precioUnitario * item.cantidad;
        const pctComisionProd = Number(
          empleado?.porcentajeComisionProducto || 0,
        );
        const comisionProd = (subtotalProd * pctComisionProd) / 100;

        lineasDetalle.push({
          tipoItem: 'producto',
          productoId: item.productoId,
          empleadoId: empleado?.id,
          cantidad: item.cantidad,
          precioUnitario,
          subtotal: subtotalProd,
          comisionAplicada: comisionProd,
        });
      }
    }

    if (!cita && lineasDetalle.length === 0) {
      throw new BadRequestException(
        'Una venta de mostrador debe incluir al menos un producto.',
      );
    }

    const totalFacturado = lineasDetalle.reduce(
      (sum, l) => sum + l.subtotal,
      0,
    );
    this.validarCobroMixto(dto, totalFacturado);
    const comisionEmpleadoTotal = lineasDetalle.reduce(
      (sum, l) => sum + l.comisionAplicada,
      0,
    );
    const yappyOrderId =
      dto.metodoPago === 'yappy' ? crypto.randomBytes(6).toString('hex') : null;

    // 4. Insertar Transacción Maestro
    const [nuevaTransaccion] = await db
      .insert(transacciones)
      .values({
        tenantId,
        citaId: cita ? cita.id : null,
        idempotencyKey,
        metodoPago: dto.metodoPago,
        totalFacturado: totalFacturado.toFixed(2),
        montoEfectivoIngresado:
          dto.montoEfectivoIngresado !== undefined &&
          dto.montoEfectivoIngresado !== null
            ? dto.montoEfectivoIngresado.toFixed(2)
            : null,
        comisionEmpleado: comisionEmpleadoTotal.toFixed(2),
        propinaEmpleado:
          dto.propinaEmpleado !== undefined && dto.propinaEmpleado !== null
            ? dto.propinaEmpleado.toFixed(2)
            : '0.00',
        rucCliente: dto.rucCliente,
        nombreFiscalCliente: dto.nombreFiscalCliente,
        yappyOrderId,
      })
      .returning();

    // 5. Insertar Detalles de Transacción (Líneas de Venta)
    await this.insertarDetalles(
      db,
      tenantId,
      nuevaTransaccion.id,
      lineasDetalle,
    );

    // 6. Procesar Pago Yappy o Actualizar Cita
    let yappyData: IYappyInitResponse | null = null;
    if (dto.metodoPago === 'yappy') {
      yappyData = await this.yappyService.initiatePayment(
        tenantId,
        yappyOrderId!,
        this.calcularMontoYappy(totalFacturado, dto.propinaEmpleado),
      );
    }

    // Yappy en modo manual queda confirmado en el acto (no recibe IPN); solo
    // Yappy Comercial espera webhook para cerrar la cita, sumar totales y facturar.
    const pagoCompletado =
      dto.metodoPago !== 'yappy' || yappyData?.modo === 'manual';

    if (cita && pagoCompletado) {
      const [citaActualizada] = await db
        .update(citas)
        .set({ estado: 'completada' })
        .where(
          and(
            eq(citas.id, cita.id),
            eq(citas.tenantId, tenantId),
            ne(citas.estado, 'completada'),
          ),
        )
        .returning({ id: citas.id, clienteId: citas.clienteId });

      if (citaActualizada?.clienteId) {
        await this.incrementarTotalesClientes(
          db,
          tenantId,
          new Map([
            [
              citaActualizada.clienteId,
              { asistencias: 1, gastado: totalFacturado },
            ],
          ]),
        );
      }

      this.dgiService
        .emitirFacturaAsync(
          tenantId,
          nuevaTransaccion.id,
          nuevaTransaccion.totalFacturado,
          dto.rucCliente,
          dto.nombreFiscalCliente,
        )
        .catch((err) => console.error('Error al emitir factura a DGI:', err));
    }

    return {
      ...nuevaTransaccion,
      yappyData,
      detalles: lineasDetalle,
    };
  }

  /**
   * Cobro conjunto de citas grupales (ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md
   * §3): una sola transacción/factura cubre todas las citas del grupo, aunque cada una tenga
   * un empleado distinto — cada línea de servicio queda etiquetada con su propia citaId y
   * empleadoId para que la comisión se atribuya correctamente (ver reportes.service.ts).
   * No admite productosAdicionales en esta primera versión: mezclar venta de mostrador con
   * cobro grupal complica la atribución sin un caso de uso real que lo pida todavía.
   */
  async cobrarGrupo(
    grupoReservaId: string,
    dto: CobrarCitaDto,
    user?: RequestUser,
  ): Promise<CobroResult> {
    this.validarMontosNoNegativos(dto);

    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    if (dto.productosAdicionales && dto.productosAdicionales.length > 0) {
      throw new BadRequestException(
        'El cobro conjunto de un grupo no admite productos adicionales todavía — cóbralos aparte.',
      );
    }

    const idempotencyKey = dto.idempotencyKey || `tx_grupo_${grupoReservaId}`;

    const txExistenteKey = await db.query.transacciones.findFirst({
      where: and(
        eq(transacciones.tenantId, tenantId),
        eq(transacciones.idempotencyKey, idempotencyKey),
      ),
      with: { detalles: true },
    });

    if (txExistenteKey) {
      return { ...txExistenteKey, idempotent: true };
    }

    // Bloqueo pesimista sobre las citas del grupo en orden determinístico para
    // serializar cobros concurrentes con distinto idempotencyKey (o efectivo tras Yappy).
    await db
      .select({ id: citas.id })
      .from(citas)
      .where(
        and(
          eq(citas.grupoReservaId, grupoReservaId),
          eq(citas.tenantId, tenantId),
        ),
      )
      .orderBy(citas.id)
      .for('update');

    const txExistentePostLock = await db.query.transacciones.findFirst({
      where: and(
        eq(transacciones.tenantId, tenantId),
        eq(transacciones.idempotencyKey, idempotencyKey),
      ),
      with: { detalles: true },
    });
    if (txExistentePostLock) {
      return { ...txExistentePostLock, idempotent: true };
    }

    const citasDelGrupo = await db.query.citas.findMany({
      where: and(
        eq(citas.grupoReservaId, grupoReservaId),
        eq(citas.tenantId, tenantId),
      ),
      with: {
        empleado: { columns: EMPLEADO_COBRO_COLUMNS },
        servicio: true,
        combo: { with: { servicios: { with: { servicio: true } } } },
      },
    });

    if (citasDelGrupo.length === 0) {
      throw new NotFoundException('No se encontraron citas para este grupo.');
    }

    for (const cita of citasDelGrupo) {
      if (user && user.rol === 'empleado' && cita.empleadoId !== user.userId) {
        throw new ForbiddenException(
          'No tienes permisos para cobrar citas asignadas a otro empleado.',
        );
      }
      if (cita.estado === 'completada' || cita.estado === 'cancelada') {
        throw new ConflictException(
          `La cita de ${cita.empleado?.nombreCompleto || 'un empleado'} ya fue procesada o cancelada.`,
        );
      }
    }

    const txExistenteGrupo = await db.query.transacciones.findFirst({
      where: and(
        eq(transacciones.tenantId, tenantId),
        eq(transacciones.grupoReservaId, grupoReservaId),
      ),
    });
    if (txExistenteGrupo) {
      throw new ConflictException(
        'Ya existe un cobro registrado para este grupo.',
      );
    }

    const citaIds = citasDelGrupo.map((c) => c.id);
    const txExistenteCita = await db.query.transacciones.findFirst({
      where: and(
        eq(transacciones.tenantId, tenantId),
        inArray(transacciones.citaId, citaIds),
      ),
    });
    if (txExistenteCita) {
      throw new ConflictException(
        'Ya existe un cobro registrado para una de las citas de este grupo.',
      );
    }

    const detalleExistenteCita = await db.query.detallesTransaccion?.findFirst({
      where: and(
        eq(detallesTransaccion.tenantId, tenantId),
        inArray(detallesTransaccion.citaId, citaIds),
      ),
    });
    if (detalleExistenteCita) {
      throw new ConflictException(
        'Ya existe un cobro registrado para una de las citas de este grupo.',
      );
    }

    const lineasDetalle: LineaDetalle[] = [];
    for (const cita of citasDelGrupo) {
      lineasDetalle.push(...this.construirLineasDeCita(cita, cita.empleado));
    }

    const totalFacturado = lineasDetalle.reduce(
      (sum, l) => sum + l.subtotal,
      0,
    );
    this.validarCobroMixto(dto, totalFacturado);
    const comisionEmpleadoTotal = lineasDetalle.reduce(
      (sum, l) => sum + l.comisionAplicada,
      0,
    );
    const yappyOrderId =
      dto.metodoPago === 'yappy' ? crypto.randomBytes(6).toString('hex') : null;

    const [nuevaTransaccion] = await db
      .insert(transacciones)
      .values({
        tenantId,
        citaId: null, // el grupo se identifica por grupoReservaId; cada cita queda en detallesTransaccion.citaId
        grupoReservaId,
        idempotencyKey,
        metodoPago: dto.metodoPago,
        totalFacturado: totalFacturado.toFixed(2),
        montoEfectivoIngresado:
          dto.montoEfectivoIngresado !== undefined &&
          dto.montoEfectivoIngresado !== null
            ? dto.montoEfectivoIngresado.toFixed(2)
            : null,
        comisionEmpleado: comisionEmpleadoTotal.toFixed(2),
        propinaEmpleado:
          dto.propinaEmpleado !== undefined && dto.propinaEmpleado !== null
            ? dto.propinaEmpleado.toFixed(2)
            : '0.00',
        rucCliente: dto.rucCliente,
        nombreFiscalCliente: dto.nombreFiscalCliente,
        yappyOrderId,
      })
      .returning();

    await this.insertarDetalles(
      db,
      tenantId,
      nuevaTransaccion.id,
      lineasDetalle,
    );

    let yappyData: IYappyInitResponse | null = null;
    if (dto.metodoPago === 'yappy') {
      yappyData = await this.yappyService.initiatePayment(
        tenantId,
        yappyOrderId!,
        this.calcularMontoYappy(totalFacturado, dto.propinaEmpleado),
      );
    }

    // Yappy en modo manual queda confirmado en el acto (no recibe IPN).
    const pagoCompletado =
      dto.metodoPago !== 'yappy' || yappyData?.modo === 'manual';

    if (pagoCompletado) {
      const citasActualizadas = await db
        .update(citas)
        .set({ estado: 'completada' })
        .where(
          and(
            inArray(citas.id, citaIds),
            eq(citas.tenantId, tenantId),
            ne(citas.estado, 'completada'),
          ),
        )
        .returning({ id: citas.id, clienteId: citas.clienteId });

      const idsActualizadas = new Set(citasActualizadas.map((c) => c.id));
      const totalesPorCliente = new Map<
        string,
        { asistencias: number; gastado: number }
      >();
      const clientePorCitaId = new Map<string, string>();
      for (const cita of citasActualizadas) {
        if (!cita.clienteId) continue;
        clientePorCitaId.set(cita.id, cita.clienteId);
        const actual = totalesPorCliente.get(cita.clienteId) ?? {
          asistencias: 0,
          gastado: 0,
        };
        actual.asistencias += 1;
        totalesPorCliente.set(cita.clienteId, actual);
      }
      for (const det of lineasDetalle) {
        if (!det.citaId || !idsActualizadas.has(det.citaId)) continue;
        const clienteId = clientePorCitaId.get(det.citaId);
        if (!clienteId) continue;
        const actual = totalesPorCliente.get(clienteId);
        if (actual) {
          actual.gastado += det.subtotal;
        }
      }
      await this.incrementarTotalesClientes(db, tenantId, totalesPorCliente);

      this.dgiService
        .emitirFacturaAsync(
          tenantId,
          nuevaTransaccion.id,
          nuevaTransaccion.totalFacturado,
          dto.rucCliente,
          dto.nombreFiscalCliente,
        )
        .catch((err) => console.error('Error al emitir factura a DGI:', err));
    }

    return {
      ...nuevaTransaccion,
      yappyData,
      detalles: lineasDetalle,
    };
  }

  private async incrementarTotalesClientes(
    db: TenantDb,
    tenantId: string,
    totalesPorCliente: Map<string, { asistencias: number; gastado: number }>,
  ) {
    for (const [clienteId, { asistencias, gastado }] of totalesPorCliente) {
      if (asistencias <= 0 && gastado <= 0) continue;
      await db
        .update(clientes)
        .set({
          totalAsistencias: sql`${clientes.totalAsistencias} + ${asistencias}`,
          totalGastado: sql`${clientes.totalGastado} + ${gastado.toFixed(2)}`,
        })
        .where(
          and(eq(clientes.id, clienteId), eq(clientes.tenantId, tenantId)),
        );
    }
  }

  private async insertarDetalles(
    db: TenantDb,
    tenantId: string,
    transaccionId: string,
    lineas: LineaDetalle[],
  ) {
    for (const detalle of lineas) {
      await db.insert(detallesTransaccion).values({
        tenantId,
        transaccionId,
        tipoItem: detalle.tipoItem,
        servicioId: detalle.servicioId || null,
        productoId: detalle.productoId || null,
        citaId: detalle.citaId || null,
        empleadoId: detalle.empleadoId || null,
        cantidad: detalle.cantidad,
        precioUnitario: detalle.precioUnitario.toFixed(2),
        subtotal: detalle.subtotal.toFixed(2),
        comisionAplicada: detalle.comisionAplicada.toFixed(2),
      });
    }
  }

  async getHistorialTransacciones(limit = 20) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    return await db.query.transacciones.findMany({
      where: eq(transacciones.tenantId, tenantId),
      orderBy: [desc(transacciones.createdAt)],
      limit,
      with: {
        cita: {
          columns: CITA_HISTORIAL_COLUMNS,
          with: {
            empleado: { columns: EMPLEADO_HISTORIAL_COLUMNS },
            servicio: true,
            cliente: true,
          },
        },
        detalles: {
          with: {
            servicio: true,
            producto: true,
          },
        },
      },
    });
  }
}
