import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CitasService } from './citas.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import { CombosService } from '../combos/combos.service';
import { AGENDA_ACTUALIZADA } from '../common/events/agenda-actualizada.event';

describe('CitasService - cancelarPorCliente', () => {
  let service: CitasService;
  let poolDb: { execute: jest.Mock; transaction: jest.Mock };
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    transaction: jest.Mock;
  };
  let citasQueue: { add: jest.Mock; remove: jest.Mock };
  let eventEmitter: { emit: jest.Mock };

  const TENANT_A = '11111111-1111-4111-8111-111111111111';
  const TENANT_B = '22222222-2222-4222-8222-222222222222';
  const CITA_ID = '33333333-3333-4333-8333-333333333333';
  const EMPLEADO_A = '44444444-4444-4444-8444-444444444444';
  const EMPLEADO_B = '55555555-5555-4555-8555-555555555555';
  const ADMIN_ID = '66666666-6666-4666-8666-666666666666';

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(rows),
    }),
  });

  const makeUpdateChain = (rows: any[]) => ({
    set: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue(rows),
      }),
    }),
  });

  beforeEach(async () => {
    const poolTx = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      update: jest.fn().mockReturnValue(
        makeUpdateChain([
          {
            id: CITA_ID,
            tenantId: TENANT_B,
            empleadoId: EMPLEADO_B,
            estado: 'cancelada',
            inicioEstimado: new Date('2026-07-26T15:00:00.000Z'),
          },
        ]),
      ),
    };

    poolDb = {
      execute: jest.fn().mockResolvedValue({ rows: [{ tenant_id: TENANT_B }] }),
      transaction: jest.fn().mockImplementation((cb) => cb(poolTx)),
    };

    tenantDb = {
      select: jest.fn().mockReturnValue(makeSelectChain([])),
      insert: jest.fn(),
      update: jest.fn().mockReturnValue(makeUpdateChain([])),
      delete: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          execute: jest.fn().mockResolvedValue(undefined),
        }),
      }),
      transaction: jest.fn().mockImplementation((cb) => cb(tenantDb)),
    };

    citasQueue = {
      add: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    eventEmitter = { emit: jest.fn() };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_A);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CitasService,
        { provide: DRIZZLE_POOL_DB, useValue: poolDb },
        { provide: getQueueToken('CITAS_QUEUE'), useValue: citasQueue },
        { provide: CombosService, useValue: { findOne: jest.fn() } },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    }).compile();

    service = module.get<CitasService>(CitasService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lanza NotFoundException (404) si la cita pertenece a otro negocio (admin)', async () => {
    tenantDb.update.mockReturnValue(makeUpdateChain([]));

    await expect(
      service.cancelarPorCliente(CITA_ID, {
        userId: ADMIN_ID,
        rol: 'admin',
        tenantId: TENANT_A,
      }),
    ).rejects.toThrow(NotFoundException);

    expect(poolDb.execute).not.toHaveBeenCalled();
    expect(citasQueue.remove).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('lanza NotFoundException (404) si la cita pertenece a otro negocio (empleado)', async () => {
    tenantDb.select.mockReturnValue(makeSelectChain([]));

    await expect(
      service.cancelarPorCliente(CITA_ID, {
        userId: EMPLEADO_A,
        rol: 'empleado',
        tenantId: TENANT_A,
      }),
    ).rejects.toThrow(NotFoundException);

    expect(poolDb.execute).not.toHaveBeenCalled();
    expect(tenantDb.transaction).not.toHaveBeenCalled();
  });

  it('lanza ForbiddenException (403) si un empleado intenta cancelar la cita de otro empleado', async () => {
    tenantDb.select.mockReturnValue(
      makeSelectChain([{ empleadoId: EMPLEADO_B }]),
    );

    await expect(
      service.cancelarPorCliente(CITA_ID, {
        userId: EMPLEADO_A,
        rol: 'empleado',
        tenantId: TENANT_A,
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(tenantDb.transaction).not.toHaveBeenCalled();
    expect(citasQueue.remove).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('permite a un empleado cancelar su propia cita, limpia jobs y emite evento de agenda sin exponer tokenCliente', async () => {
    const inicio = new Date('2026-07-26T15:00:00.000Z');
    const citaCanceladaDb = {
      id: CITA_ID,
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_A,
      estado: 'cancelada',
      inicioEstimado: inicio,
      notas: 'Motivo de prueba',
      tokenCliente: 'secret-client-token',
      tokenExpiraEn: inicio,
    };

    tenantDb.select.mockReturnValue(
      makeSelectChain([{ empleadoId: EMPLEADO_A }]),
    );
    tenantDb.update.mockReturnValue(makeUpdateChain([citaCanceladaDb]));

    const result = await service.cancelarPorCliente(CITA_ID, {
      userId: EMPLEADO_A,
      rol: 'empleado',
      tenantId: TENANT_A,
    });

    expect(result).toEqual({
      id: CITA_ID,
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_A,
      estado: 'cancelada',
      inicioEstimado: inicio,
      notas: 'Motivo de prueba',
    });
    expect(result).not.toHaveProperty('tokenCliente');
    expect(result).not.toHaveProperty('tokenExpiraEn');
    expect(poolDb.execute).not.toHaveBeenCalled();
    expect(citasQueue.remove).toHaveBeenCalledWith(`recordatorio_${CITA_ID}`);
    expect(citasQueue.remove).toHaveBeenCalledWith(`retraso_${CITA_ID}`);
    expect(citasQueue.remove).toHaveBeenCalledWith(`confirmacion_${CITA_ID}`);
    expect(citasQueue.remove).toHaveBeenCalledWith(`liberar_${CITA_ID}`);
    expect(eventEmitter.emit).toHaveBeenCalledWith(AGENDA_ACTUALIZADA, {
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_A,
      fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('permite a admin cancelar cualquier cita de su negocio, limpia jobs y emite evento', async () => {
    const inicio = new Date('2026-07-26T15:00:00.000Z');
    const citaCancelada = {
      id: CITA_ID,
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_B,
      estado: 'cancelada',
      inicioEstimado: inicio,
    };

    tenantDb.update.mockReturnValue(makeUpdateChain([citaCancelada]));

    const result = await service.cancelarPorCliente(CITA_ID, {
      userId: ADMIN_ID,
      rol: 'admin',
      tenantId: TENANT_A,
    });

    expect(result).toEqual(citaCancelada);
    expect(poolDb.execute).not.toHaveBeenCalled();
    expect(citasQueue.remove).toHaveBeenCalledTimes(4);
    expect(eventEmitter.emit).toHaveBeenCalledWith(AGENDA_ACTUALIZADA, {
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_B,
      fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('permite a recepcion cancelar cualquier cita de su negocio', async () => {
    const inicio = new Date('2026-07-26T15:00:00.000Z');
    const citaCancelada = {
      id: CITA_ID,
      tenantId: TENANT_A,
      empleadoId: EMPLEADO_B,
      estado: 'cancelada',
      inicioEstimado: inicio,
    };

    tenantDb.update.mockReturnValue(makeUpdateChain([citaCancelada]));

    const result = await service.cancelarPorCliente(CITA_ID, {
      userId: '77777777-7777-4777-8777-777777777777',
      rol: 'recepcion',
      tenantId: TENANT_A,
    });

    expect(result).toEqual(citaCancelada);
    expect(poolDb.execute).not.toHaveBeenCalled();
    expect(citasQueue.remove).toHaveBeenCalledTimes(4);
    expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
  });

  describe('exclusión de tokenCliente y tokenExpiraEn en respuestas HTTP', () => {
    const SERVICIO_ID = '88888888-8888-4888-8888-888888888888';
    const CLIENTE_ID = '99999999-9999-4999-9999-999999999999';
    const inicio = new Date(Date.now() + 48 * 60 * 60 * 1000);

    const citaCompletaDb = {
      id: CITA_ID,
      tenantId: TENANT_A,
      clienteId: CLIENTE_ID,
      empleadoId: EMPLEADO_A,
      servicioId: SERVICIO_ID,
      comboId: null,
      pacienteId: null,
      grupoReservaId: null,
      inicioEstimado: inicio,
      finEstimado: new Date(inicio.getTime() + 30 * 60000),
      inicioReal: null,
      finReal: null,
      origen: 'web_publica',
      estado: 'programada',
      idempotencyKey: 'idem-1',
      tokenCliente: 'secret-token-cliente',
      tokenExpiraEn: inicio,
      notas: 'Corte clásico',
      confirmada: false,
      confirmacionSolicitadaEn: null,
      createdAt: new Date('2026-07-26T12:00:00.000Z'),
    };

    it('crearCita omite tokenCliente y tokenExpiraEn en creación nueva y en rama idempotente', async () => {
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );

      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          onConflictDoNothing: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([citaCompletaDb]),
          }),
        }),
      });

      const dto = {
        clienteId: CLIENTE_ID,
        empleadoId: EMPLEADO_A,
        servicioId: SERVICIO_ID,
        inicioEstimado: inicio.toISOString(),
        origen: 'web_publica' as const,
        notas: 'Corte clásico',
      };

      const resNueva = await service.crearCita(dto, 'idem-1', false);
      expect(resNueva.isExisting).toBe(false);
      expect(resNueva.cita).not.toHaveProperty('tokenCliente');
      expect(resNueva.cita).not.toHaveProperty('tokenExpiraEn');
      expect(resNueva.cita.inicioEstimado).toEqual(inicio);
      expect(resNueva.cita.notas).toBe('Corte clásico');

      // Rama idempotente: onConflictDoNothing devuelve [] y re-lee de la BD
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([citaCompletaDb]));

      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          onConflictDoNothing: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([]),
          }),
        }),
      });

      const resExistente = await service.crearCita(dto, 'idem-1', false);
      expect(resExistente.isExisting).toBe(true);
      expect(resExistente.cita).not.toHaveProperty('tokenCliente');
      expect(resExistente.cita).not.toHaveProperty('tokenExpiraEn');
      expect(resExistente.cita.inicioEstimado).toEqual(inicio);
      expect(resExistente.cita.notas).toBe('Corte clásico');
    });

    it('crearCitasGrupales omite tokenCliente y tokenExpiraEn en creación nueva y en rama idempotente (23505)', async () => {
      const citaGrupoDb = {
        ...citaCompletaDb,
        grupoReservaId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      };

      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]));

      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([citaGrupoDb]),
        }),
      });

      const dtoGrupal = {
        citas: [
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicio.toISOString(),
            origen: 'manual_admin' as const,
            notas: 'Grupo 1',
          },
        ],
      };

      const resNuevo = await service.crearCitasGrupales(
        dtoGrupal,
        'idem-grupo',
        false,
      );
      expect(resNuevo.isExisting).toBe(false);
      expect(resNuevo.citas[0]).not.toHaveProperty('tokenCliente');
      expect(resNuevo.citas[0]).not.toHaveProperty('tokenExpiraEn');
      expect(resNuevo.citas[0].notas).toBe('Corte clásico');

      // Rama idempotente (23505)
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([citaGrupoDb]));

      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          returning: jest.fn().mockRejectedValue({ code: '23505' }),
        }),
      });

      const resExistente = await service.crearCitasGrupales(
        dtoGrupal,
        'idem-grupo',
        false,
      );
      expect(resExistente.isExisting).toBe(true);
      expect(resExistente.citas[0]).not.toHaveProperty('tokenCliente');
      expect(resExistente.citas[0]).not.toHaveProperty('tokenExpiraEn');
    });

    it('confirmarCita valida el token contra BD y omite tokenCliente y tokenExpiraEn al confirmar o si ya estaba confirmada', async () => {
      const poolTx = {
        execute: jest.fn().mockResolvedValue({ rows: [] }),
        select: jest.fn(),
        update: jest.fn(),
      };
      poolDb.execute.mockResolvedValue({ rows: [{ tenant_id: TENANT_A }] });
      poolDb.transaction.mockImplementation((cb) => cb(poolTx));

      // 1. Confirmación nueva
      poolTx.select.mockReturnValueOnce(makeSelectChain([citaCompletaDb]));
      poolTx.update.mockReturnValueOnce(
        makeUpdateChain([{ ...citaCompletaDb, confirmada: true }]),
      );

      const resConfirmada = await service.confirmarCita(
        CITA_ID,
        'secret-token-cliente',
      );
      expect(resConfirmada.confirmada).toBe(true);
      expect(resConfirmada).not.toHaveProperty('tokenCliente');
      expect(resConfirmada).not.toHaveProperty('tokenExpiraEn');
      expect(resConfirmada.notas).toBe('Corte clásico');

      // 2. Rama idempotente (ya confirmada)
      poolTx.select.mockReturnValueOnce(
        makeSelectChain([{ ...citaCompletaDb, confirmada: true }]),
      );
      const resYaConfirmada = await service.confirmarCita(
        CITA_ID,
        'secret-token-cliente',
      );
      expect(resYaConfirmada.confirmada).toBe(true);
      expect(resYaConfirmada).not.toHaveProperty('tokenCliente');
      expect(resYaConfirmada).not.toHaveProperty('tokenExpiraEn');
      expect(poolTx.update).toHaveBeenCalledTimes(1);

      // 3. Token incorrecto sigue rechazándose
      poolTx.select.mockReturnValueOnce(makeSelectChain([citaCompletaDb]));
      await expect(
        service.confirmarCita(CITA_ID, 'token-invalido'),
      ).rejects.toThrow(BadRequestException);
    });

    it('obtenerCitasAgenda proyecta columnas sin tokenCliente ni tokenExpiraEn', async () => {
      const orderBy = jest.fn().mockResolvedValue([]);
      const where = jest.fn().mockReturnValue({ orderBy });
      const leftJoin5 = jest.fn().mockReturnValue({ where });
      const leftJoin4 = jest.fn().mockReturnValue({ leftJoin: leftJoin5 });
      const leftJoin3 = jest.fn().mockReturnValue({ leftJoin: leftJoin4 });
      const leftJoin2 = jest.fn().mockReturnValue({ leftJoin: leftJoin3 });
      const leftJoin1 = jest.fn().mockReturnValue({ leftJoin: leftJoin2 });
      const from = jest.fn().mockReturnValue({ leftJoin: leftJoin1 });
      tenantDb.select.mockReturnValueOnce({ from });

      await service.obtenerCitasAgenda({
        user: { userId: EMPLEADO_A, rol: 'admin' },
        fechaStr: '2026-07-26',
      });

      const selectCols = tenantDb.select.mock.calls[0][0];
      expect(selectCols).not.toHaveProperty('tokenCliente');
      expect(selectCols).not.toHaveProperty('tokenExpiraEn');
      expect(selectCols).toHaveProperty('inicioEstimado');
    });
  });
});
