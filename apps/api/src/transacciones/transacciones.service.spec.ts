import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TransaccionesService } from './transacciones.service';
import { CobrarCitaDto } from './dto/cobrar-cita.dto';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { YappyService } from '../yappy/yappy.service';
import { DgiService } from '../dgi/dgi.service';
import { ProductosService } from '../productos/productos.service';
import { TenantContext } from '../database/tenant/tenant-context';
import { citas, clientes } from '../database/schema';

function makeInsertChain() {
  return jest.fn((vals: any) => {
    const p: any = Promise.resolve(undefined);
    p.returning = jest.fn().mockResolvedValue([{ id: 'tx-1', ...vals }]);
    return p;
  });
}

describe('TransaccionesService', () => {
  let service: TransaccionesService;
  let yappyService: { initiatePayment: jest.Mock };
  let dgiService: { emitirFacturaAsync: jest.Mock };
  let productosService: { descontarStockAtomico: jest.Mock };
  let db: any;

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CITA_ID = 'cita-1';
  const EMPLEADO_ID = 'empleado-1';

  function baseCita(overrides: Partial<Record<string, any>> = {}) {
    return {
      id: CITA_ID,
      estado: 'en_curso',
      comboId: null,
      combo: null,
      empleadoId: EMPLEADO_ID,
      empleado: {
        id: EMPLEADO_ID,
        porcentajeComision: '10',
        nombreCompleto: 'Empleado QA',
      },
      servicio: { id: 'servicio-1', precioBase: '25.00' },
      ...overrides,
    };
  }

  beforeEach(async () => {
    yappyService = {
      initiatePayment: jest
        .fn()
        .mockResolvedValue({ modo: 'manual', orderId: 'yp-1' }),
    };
    dgiService = { emitirFacturaAsync: jest.fn().mockResolvedValue(undefined) };
    productosService = { descontarStockAtomico: jest.fn() };

    const makeForChain = () => ({
      for: jest.fn().mockResolvedValue([]),
      orderBy: jest.fn().mockReturnValue({
        for: jest.fn().mockResolvedValue([]),
      }),
    });

    db = {
      query: {
        transacciones: { findFirst: jest.fn() },
        citas: { findFirst: jest.fn(), findMany: jest.fn() },
        usuarios: { findFirst: jest.fn() },
        detallesTransaccion: { findFirst: jest.fn() },
      },
      select: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockImplementation(makeForChain),
        }),
      }),
      insert: jest.fn(() => ({ values: makeInsertChain() })),
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockImplementation(() => {
            const p: any = Promise.resolve(undefined);
            p.returning = jest
              .fn()
              .mockResolvedValue([{ id: CITA_ID, clienteId: 'cli-1' }]);
            return p;
          }),
        }),
      }),
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(db);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransaccionesService,
        { provide: YappyService, useValue: yappyService },
        { provide: DgiService, useValue: dgiService },
        { provide: ProductosService, useValue: productosService },
      ],
    }).compile();

    service = module.get<TransaccionesService>(TransaccionesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('devuelve la transacción existente sin volver a cobrar cuando la idempotencyKey ya se procesó', async () => {
    db.query.transacciones.findFirst.mockResolvedValue({
      id: 'tx-vieja',
      detalles: [],
    });

    const result = await service.cobrarCita(CITA_ID, {
      idempotencyKey: 'key-1',
      metodoPago: 'efectivo',
    } as any);

    expect(result.idempotent).toBe(true);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('lanza NotFoundException si la cita no existe', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(undefined);

    await expect(
      service.cobrarCita(CITA_ID, { metodoPago: 'efectivo' } as any),
    ).rejects.toThrow(NotFoundException);
  });

  it('lanza ForbiddenException si un empleado intenta cobrar una cita ajena', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(baseCita());

    await expect(
      service.cobrarCita(CITA_ID, { metodoPago: 'efectivo' } as any, {
        rol: 'empleado',
        userId: 'otro-empleado',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lanza ConflictException si la cita ya fue completada o cancelada', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(
      baseCita({ estado: 'completada' }),
    );

    await expect(
      service.cobrarCita(CITA_ID, { metodoPago: 'efectivo' } as any),
    ).rejects.toThrow(ConflictException);
  });

  it('lanza ConflictException si ya existe una transacción registrada para la cita', async () => {
    db.query.transacciones.findFirst
      .mockResolvedValueOnce(undefined) // idempotencyKey check
      .mockResolvedValueOnce({ id: 'tx-ya-existe' }); // txExistenteCita check
    db.query.citas.findFirst.mockResolvedValue(baseCita());

    await expect(
      service.cobrarCita(CITA_ID, { metodoPago: 'efectivo' } as any),
    ).rejects.toThrow(ConflictException);
  });

  it('cobra un servicio simple: calcula total y comisión, marca la cita completada y emite factura DGI', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(baseCita());

    const result = await service.cobrarCita(CITA_ID, {
      metodoPago: 'efectivo',
    } as any);

    expect(result.totalFacturado).toBe('25.00');
    expect(result.comisionEmpleado).toBe('2.50'); // 25 * 10%
    expect(db.update).toHaveBeenCalledWith(citas);
    expect(dgiService.emitirFacturaAsync).toHaveBeenCalledWith(
      TENANT_ID,
      'tx-1',
      '25.00',
      undefined,
      undefined,
    );
  });

  it('cobra un combo generando una línea de detalle por cada servicio del combo', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(
      baseCita({
        comboId: 'combo-1',
        combo: {
          servicios: [
            { servicioId: 'svc-a', precioAsignado: '10.00' },
            { servicioId: 'svc-b', precioAsignado: '15.00' },
          ],
        },
      }),
    );

    const result = await service.cobrarCita(CITA_ID, {
      metodoPago: 'efectivo',
    } as any);

    expect(result.totalFacturado).toBe('25.00');
    expect(result.detalles).toHaveLength(2);
  });

  it('con método de pago yappy comercial no marca la cita como completada ni emite factura DGI todavía (espera webhook)', async () => {
    yappyService.initiatePayment.mockResolvedValueOnce({
      modo: 'comercial',
      orderId: 'yp-1',
    });
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(baseCita());

    await service.cobrarCita(CITA_ID, { metodoPago: 'yappy' } as any);

    expect(yappyService.initiatePayment).toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalledWith(citas);
    expect(db.update).not.toHaveBeenCalledWith(clientes);
    expect(dgiService.emitirFacturaAsync).not.toHaveBeenCalled();
  });

  it('con método de pago yappy manual completa la cita, suma totales del cliente y emite factura DGI', async () => {
    yappyService.initiatePayment.mockResolvedValueOnce({
      modo: 'manual',
      orderId: 'yp-manual-1',
      numeroPersonal: '6111-2222',
    });
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(
      baseCita({ clienteId: 'cli-1' }),
    );

    await service.cobrarCita(CITA_ID, { metodoPago: 'yappy' } as any);

    expect(db.update).toHaveBeenCalledWith(citas);
    expect(db.update).toHaveBeenCalledWith(clientes);
    expect(dgiService.emitirFacturaAsync).toHaveBeenCalled();
  });

  it('rechaza una venta de mostrador sin cita y sin productos adicionales', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);

    await expect(
      service.cobrarCita(null, { metodoPago: 'efectivo' } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('getHistorialTransacciones consulta scopeado al tenant actual', async () => {
    db.query.transacciones.findMany = jest
      .fn()
      .mockResolvedValue([{ id: 'tx-1' }]);
    const result = await service.getHistorialTransacciones(5);
    expect(result).toEqual([{ id: 'tx-1' }]);
    expect(db.query.transacciones.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5 }),
    );
  });

  it('getHistorialTransacciones proyecta columnas explícitas en cita y empleado sin exponer hashes ni tokens', async () => {
    const fullRow = {
      id: 'tx-1',
      cita: {
        id: 'cita-1',
        estado: 'completada',
        tokenCliente: 'secret-client-token',
        tokenExpiraEn: new Date('2026-12-31T00:00:00Z'),
        empleado: {
          id: 'emp-1',
          nombreCompleto: 'Empleado QA',
          rol: 'empleado',
          password: '$2b$10$hashedpassword',
          pinAcceso: '$2b$10$hashedpin',
          tokenActivacion: 'secret-activation',
          tokenExpiraEn: new Date('2026-12-31T00:00:00Z'),
          webauthnCredentialId: 'cred-secret',
        },
      },
    };
    const project = (obj: any, cols?: Record<string, boolean>) =>
      cols
        ? Object.fromEntries(
            Object.entries(obj).filter(([k]) => cols[k] === true),
          )
        : { ...obj };

    db.query.transacciones.findMany = jest.fn((opts?: any) => {
      const citaCols = opts?.with?.cita?.columns;
      const empCols = opts?.with?.cita?.with?.empleado?.columns;
      return Promise.resolve([
        {
          id: fullRow.id,
          cita: {
            ...project(fullRow.cita, citaCols),
            empleado: project(fullRow.cita.empleado, empCols),
          },
        },
      ]);
    });

    const result: any[] = await service.getHistorialTransacciones(10);

    expect(result[0].cita).not.toHaveProperty('tokenCliente');
    expect(result[0].cita).not.toHaveProperty('tokenExpiraEn');
    expect(result[0].cita.empleado).not.toHaveProperty('password');
    expect(result[0].cita.empleado).not.toHaveProperty('pinAcceso');
    expect(result[0].cita.empleado).not.toHaveProperty('tokenActivacion');
    expect(result[0].cita.empleado).not.toHaveProperty('tokenExpiraEn');
    expect(result[0].cita.empleado).not.toHaveProperty('webauthnCredentialId');
  });

  it('cobrarCita solicita columnas explícitas de empleado sin credenciales', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(baseCita());

    await service.cobrarCita(CITA_ID, { metodoPago: 'efectivo' } as any);

    const callArg = db.query.citas.findFirst.mock.calls[0][0];
    expect(callArg.with.empleado).toEqual({
      columns: expect.objectContaining({
        id: true,
        nombreCompleto: true,
        porcentajeComision: true,
        porcentajeComisionProducto: true,
      }),
    });
    expect(callArg.with.empleado.columns).not.toHaveProperty('password');
    expect(callArg.with.empleado.columns).not.toHaveProperty('pinAcceso');
    expect(callArg.with.empleado.columns).not.toHaveProperty('tokenActivacion');
  });

  it('venta de mostrador rechaza con 404 si empleadoId pertenece a otro negocio o está inactivo', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.usuarios.findFirst.mockResolvedValue(undefined);

    await expect(
      service.cobrarCita(null, {
        metodoPago: 'efectivo',
        empleadoId: '11111111-1111-4111-8111-111111111119',
        productosAdicionales: [
          {
            productoId: '22222222-2222-4222-8222-222222222229',
            cantidad: 1,
          },
        ],
      } as any),
    ).rejects.toThrow(NotFoundException);

    expect(productosService.descontarStockAtomico).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('rechaza montos negativos en CobrarCitaDto (DTO validation) y en servicio', async () => {
    const dtoNegativo = plainToInstance(CobrarCitaDto, {
      metodoPago: 'efectivo',
      montoEfectivoIngresado: -10,
      propinaEmpleado: -5,
    });
    const errores = await validate(dtoNegativo);
    const propiedadesConError = errores.map((e) => e.property);
    expect(propiedadesConError).toContain('montoEfectivoIngresado');
    expect(propiedadesConError).toContain('propinaEmpleado');

    const dtoValido = plainToInstance(CobrarCitaDto, {
      metodoPago: 'efectivo',
      montoEfectivoIngresado: 0,
      propinaEmpleado: 0,
      empleadoId: '11111111-1111-4111-8111-111111111111',
      productosAdicionales: [
        {
          productoId: '22222222-2222-4222-8222-222222222222',
          cantidad: 1,
        },
      ],
    });
    expect(await validate(dtoValido)).toHaveLength(0);

    await expect(
      service.cobrarCita(CITA_ID, {
        metodoPago: 'efectivo',
        montoEfectivoIngresado: -1,
      } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.cobrarGrupo('grupo-1', {
        metodoPago: 'efectivo',
        propinaEmpleado: -1,
      } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('cobrarCita actualiza totalAsistencias (+1) y totalGastado (+totalFacturado) del cliente, sin duplicar en reintento idempotente', async () => {
    db.query.transacciones.findFirst.mockResolvedValueOnce(undefined);
    db.query.citas.findFirst.mockResolvedValueOnce(
      baseCita({ clienteId: 'cli-1' }),
    );

    await service.cobrarCita(CITA_ID, {
      metodoPago: 'efectivo',
      idempotencyKey: 'idem-cli-1',
    } as any);

    expect(db.update).toHaveBeenCalledWith(clientes);

    // Reintento idempotente: no vuelve a actualizar clientes
    db.update.mockClear();
    db.query.transacciones.findFirst.mockResolvedValueOnce({
      id: 'tx-1',
      detalles: [],
    });

    const retry = await service.cobrarCita(CITA_ID, {
      metodoPago: 'efectivo',
      idempotencyKey: 'idem-cli-1',
    } as any);

    expect(retry.idempotent).toBe(true);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('cobrarGrupo acumula asistencias y gasto por cliente sin duplicar líneas de combo ni en pago Yappy comercial pendiente', async () => {
    db.query.transacciones.findFirst.mockResolvedValueOnce(undefined);
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({
        id: 'c1',
        clienteId: 'cli-1',
        comboId: 'combo-1',
        combo: {
          servicios: [
            { servicioId: 's1', precioAsignado: '15.00' },
            { servicioId: 's2', precioAsignado: '10.00' },
          ],
        },
      }),
      baseCita({
        id: 'c2',
        clienteId: 'cli-1',
        servicio: { id: 's3', precioBase: '20.00' },
      }),
    ]);
    db.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            { id: 'c1', clienteId: 'cli-1' },
            { id: 'c2', clienteId: 'cli-1' },
          ]),
        }),
      }),
    });

    await service.cobrarGrupo('grupo-1', { metodoPago: 'efectivo' } as any);

    const clienteUpdates = db.update.mock.calls.filter(
      (call: unknown[]) => call[0] === clientes,
    );
    expect(clienteUpdates).toHaveLength(1);

    // Yappy comercial pendiente no actualiza clientes ni completa citas
    db.update.mockClear();
    yappyService.initiatePayment.mockResolvedValueOnce({
      modo: 'comercial',
      orderId: 'yp-com-1',
    });
    db.query.transacciones.findFirst.mockResolvedValueOnce(undefined);
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({ id: 'c3', clienteId: 'cli-1' }),
    ]);

    await service.cobrarGrupo('grupo-2', { metodoPago: 'yappy' } as any);
    expect(db.update).not.toHaveBeenCalledWith(clientes);
    expect(db.update).not.toHaveBeenCalledWith(citas);

    // Yappy manual en grupo sí completa citas, actualiza clientes y emite DGI
    db.update.mockClear();
    dgiService.emitirFacturaAsync.mockClear();
    yappyService.initiatePayment.mockResolvedValueOnce({
      modo: 'manual',
      orderId: 'yp-man-2',
      numeroPersonal: '6111-2222',
    });
    db.query.transacciones.findFirst.mockResolvedValueOnce(undefined);
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({ id: 'c4', clienteId: 'cli-1' }),
    ]);
    db.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          returning: jest
            .fn()
            .mockResolvedValue([{ id: 'c4', clienteId: 'cli-1' }]),
        }),
      }),
    });

    await service.cobrarGrupo('grupo-3', { metodoPago: 'yappy' } as any);
    expect(db.update).toHaveBeenCalledWith(citas);
    expect(db.update).toHaveBeenCalledWith(clientes);
    expect(dgiService.emitirFacturaAsync).toHaveBeenCalled();
  });

  it('cobrarGrupo rechaza con ConflictException si ya existe una transacción para el grupo (ej. efectivo tras Yappy)', async () => {
    db.query.transacciones.findFirst
      .mockResolvedValueOnce(undefined) // fast-path idempotencyKey
      .mockResolvedValueOnce(undefined) // post-lock idempotencyKey
      .mockResolvedValueOnce({ id: 'tx-yappy-existente' }); // txExistenteGrupo
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({ id: 'c1', clienteId: 'cli-1' }),
    ]);

    await expect(
      service.cobrarGrupo('grupo-dup', {
        metodoPago: 'efectivo',
        idempotencyKey: 'otra-key',
      } as any),
    ).rejects.toThrow(ConflictException);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('cobro mixto exige parte en efectivo > 0 y < total + propina en cobrarCita y cobrarGrupo', async () => {
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValue(baseCita()); // $25.00

    await expect(
      service.cobrarCita(CITA_ID, {
        metodoPago: 'mixto',
        montoEfectivoIngresado: 0,
      } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.cobrarCita(CITA_ID, {
        metodoPago: 'mixto',
        montoEfectivoIngresado: 25,
      } as any),
    ).rejects.toThrow(BadRequestException);

    // Con propina de $5 (total + propina = $30), $25 en efectivo sí es válido (< 30)
    const res = await service.cobrarCita(CITA_ID, {
      metodoPago: 'mixto',
      montoEfectivoIngresado: 25,
      propinaEmpleado: 5,
    } as any);
    expect(res.montoEfectivoIngresado).toBe('25.00');
    expect(res.totalFacturado).toBe('25.00');
    expect(res.propinaEmpleado).toBe('5.00');

    // En cobrarGrupo también valida contra total + propina
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({ id: 'c1', clienteId: 'cli-1' }), // $25.00
    ]);
    await expect(
      service.cobrarGrupo('grupo-mix-bad', {
        metodoPago: 'mixto',
        montoEfectivoIngresado: 30,
        propinaEmpleado: 5,
      } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('Yappy inicia la orden por totalFacturado + propina en centavos exactos sin alterar transacciones ni DGI', async () => {
    yappyService.initiatePayment.mockResolvedValue({
      modo: 'comercial',
      orderId: 'yp-propina',
    });
    db.query.transacciones.findFirst.mockResolvedValue(undefined);
    db.query.citas.findFirst.mockResolvedValueOnce(
      baseCita({ servicio: { id: 's1', precioBase: '15.10' } }),
    );

    const resCita = await service.cobrarCita(CITA_ID, {
      metodoPago: 'yappy',
      propinaEmpleado: 2.2,
    } as any);

    expect(yappyService.initiatePayment).toHaveBeenCalledWith(
      TENANT_ID,
      expect.any(String),
      17.3,
    );
    expect(resCita.totalFacturado).toBe('15.10');
    expect(resCita.propinaEmpleado).toBe('2.20');

    yappyService.initiatePayment.mockClear();
    db.query.citas.findMany.mockResolvedValueOnce([
      baseCita({
        id: 'c1',
        servicio: { id: 's1', precioBase: '10.10' },
      }),
      baseCita({
        id: 'c2',
        servicio: { id: 's2', precioBase: '5.20' },
      }),
    ]);

    const resGrupo = await service.cobrarGrupo('grupo-yappy-prop', {
      metodoPago: 'yappy',
      propinaEmpleado: 2.3,
    } as any);

    expect(yappyService.initiatePayment).toHaveBeenCalledWith(
      TENANT_ID,
      expect.any(String),
      17.6,
    );
    expect(resGrupo.totalFacturado).toBe('15.30');
    expect(resGrupo.propinaEmpleado).toBe('2.30');
    expect(dgiService.emitirFacturaAsync).not.toHaveBeenCalled();
  });
});
