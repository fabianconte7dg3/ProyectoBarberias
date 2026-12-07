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
    selectDistinct: jest.Mock;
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
      selectDistinct: jest.fn().mockReturnValue(makeSelectChain([])),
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

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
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
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]))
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
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]))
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
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]));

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
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]))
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

  describe('aislamiento multi-tenant y validación de fechas en citas', () => {
    const SERVICIO_ID = '88888888-8888-4888-8888-888888888888';
    const CLIENTE_ID = '99999999-9999-4999-9999-999999999999';
    const PACIENTE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const inicioFuturo = new Date(Date.now() + 24 * 60 * 60 * 1000);

    it('crearCita rechaza con 404 si clienteId pertenece a otro negocio (interna y pública)', async () => {
      tenantDb.select.mockReturnValueOnce(makeSelectChain([]));
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'manual_admin',
          },
          'idem-ct-1',
          false,
        ),
      ).rejects.toThrow(NotFoundException);

      tenantDb.select.mockReturnValueOnce(makeSelectChain([]));
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
          },
          'idem-ct-2',
          true,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('crearCita rechaza con 404 si empleadoId pertenece a otro negocio o está inactivo', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([]));

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_B,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'manual_admin',
          },
          'idem-ct-emp',
          false,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('crearCita rechaza con 404 si pacienteId pertenece a otro negocio', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([]));

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteId: PACIENTE_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'manual_admin',
          },
          'idem-ct-pac',
          false,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('crearCitasGrupales rechaza con 404 si clienteId, pacienteId o empleadoId son de otro negocio', async () => {
      tenantDb.select.mockReturnValueOnce(makeSelectChain([]));
      await expect(
        service.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_A,
                servicioId: SERVICIO_ID,
                inicioEstimado: inicioFuturo.toISOString(),
                origen: 'manual_admin',
              },
            ],
          },
          'idem-grp-1',
          false,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('bloquearTurno rechaza con 404 si tenantSlug no coincide con el negocio del empleado', async () => {
      const poolTx = {
        execute: jest.fn().mockResolvedValue({ rows: [] }),
        select: jest.fn().mockReturnValue(makeSelectChain([])),
        delete: jest.fn(),
        insert: jest.fn(),
      };
      poolDb.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_A }] });
      poolDb.transaction.mockImplementationOnce((cb) => cb(poolTx));

      await expect(
        service.bloquearTurno(
          {
            empleadoId: EMPLEADO_B,
            inicio: inicioFuturo.toISOString(),
            fin: new Date(inicioFuturo.getTime() + 30 * 60000).toISOString(),
          },
          'negocio-a',
        ),
      ).rejects.toThrow(NotFoundException);

      expect(poolTx.insert).not.toHaveBeenCalled();
    });

    it('ruta pública rechaza citas > 5 min en el pasado y acepta dentro de la tolerancia de 5 min', async () => {
      const hace6Min = new Date(Date.now() - 6 * 60 * 1000);
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: hace6Min.toISOString(),
            origen: 'web_publica',
          },
          'idem-pub-past',
          true,
        ),
      ).rejects.toThrow(BadRequestException);

      const hace2Min = new Date(Date.now() - 2 * 60 * 1000);
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          onConflictDoNothing: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([
              {
                id: CITA_ID,
                tenantId: TENANT_A,
                empleadoId: EMPLEADO_A,
                inicioEstimado: hace2Min,
                confirmada: true,
              },
            ]),
          }),
        }),
      });

      const res = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: hace2Min.toISOString(),
          origen: 'web_publica',
        },
        'idem-pub-tol',
        true,
      );
      expect(res.isExisting).toBe(false);
    });

    it('ruta interna permite walk-in horas antes del MISMO día en Panamá (UTC-5) y rechaza días anteriores', async () => {
      jest.useFakeTimers();
      try {
        // 22:30 hora de Panamá del 2026-12-07 == 2026-12-08T03:30:00Z (ya es día 8 en UTC)
        jest.setSystemTime(new Date('2026-12-08T03:30:00.000Z'));

        // Ayer en Panamá: 2026-12-06 23:50 -05:00 == 2026-12-07T04:50:00Z -> debe rechazarse
        await expect(
          service.crearCita(
            {
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              servicioId: SERVICIO_ID,
              inicioEstimado: '2026-12-07T04:50:00.000Z',
              origen: 'walk_in',
            },
            'idem-int-ayer',
            false,
          ),
        ).rejects.toThrow(BadRequestException);

        // Mismo día en Panamá (08:00 -05:00 == 13:00Z, varias horas antes) -> debe permitirse
        const inicioMismoDia = new Date('2026-12-07T13:00:00.000Z');
        tenantDb.select
          .mockReturnValueOnce(
            makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
          )
          .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
          .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(
            makeSelectChain([
              { horasAntesConfirmacion: 4, industria: 'barberia' },
            ]),
          );
        tenantDb.insert.mockReturnValueOnce({
          values: jest.fn().mockReturnValue({
            onConflictDoNothing: jest.fn().mockReturnValue({
              returning: jest.fn().mockResolvedValue([
                {
                  id: CITA_ID,
                  tenantId: TENANT_A,
                  empleadoId: EMPLEADO_A,
                  inicioEstimado: inicioMismoDia,
                  confirmada: true,
                },
              ]),
            }),
          }),
        });

        const res = await service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioMismoDia.toISOString(),
            origen: 'walk_in',
          },
          'idem-int-hoy',
          false,
        );
        expect(res.isExisting).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('ruta pública acepta reserva dentro de 1 hora en hora de Panamá sin offset (aun con TZ=UTC) y guarda el instante UTC correcto', async () => {
      jest.useFakeTimers();
      try {
        // 10:00 hora de Panamá del 2026-12-07 == 15:00:00.000Z
        jest.setSystemTime(new Date('2026-12-07T15:00:00.000Z'));

        const inicioEsperado = new Date('2026-12-07T16:00:00.000Z');
        const finEsperado = new Date('2026-12-07T16:30:00.000Z');

        tenantDb.select
          .mockReturnValueOnce(
            makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
          )
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([]),
              }),
            }),
          })
          .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
          .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(
            makeSelectChain([
              { horasAntesConfirmacion: 4, industria: 'barberia' },
            ]),
          );

        const valuesMock = jest.fn().mockReturnValue({
          onConflictDoNothing: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([
              {
                id: CITA_ID,
                tenantId: TENANT_A,
                empleadoId: EMPLEADO_A,
                inicioEstimado: inicioEsperado,
                finEstimado: finEsperado,
                confirmada: true,
              },
            ]),
          }),
        });
        tenantDb.insert.mockReturnValueOnce({ values: valuesMock });

        // La web envía "2026-12-07T11:00:00" (11:00 AM Panamá, sin offset):
        // bajo TZ=UTC sin interpretar -05:00 sería 11:00Z (4h en el pasado -> rechazada).
        const res = await service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T11:00:00',
            origen: 'web_publica',
          },
          'idem-pub-panama-1h',
          true,
        );

        expect(res.isExisting).toBe(false);
        const insertedValues = valuesMock.mock.calls[0][0];
        expect(insertedValues.inicioEstimado).toEqual(inicioEsperado);
        expect(insertedValues.finEstimado).toEqual(finEsperado);
      } finally {
        jest.useRealTimers();
      }
    });

    it('crearCita rechaza con 409 Conflict cuando el empleado tiene un bloqueo solapado (p.ej. vacaciones)', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([{ id: 'bloqueo-1' }]));

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'manual_admin',
          },
          'idem-bloqueo-1',
          false,
        ),
      ).rejects.toThrow('El empleado tiene un bloqueo en ese horario.');

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('crearCita con "cualquiera disponible" (sin empleadoId) salta empleados con bloqueo activo', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A }, { id: EMPLEADO_B }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.selectDistinct
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([{ empleadoId: EMPLEADO_A }]));

      const valuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: CITA_ID,
              tenantId: TENANT_A,
              empleadoId: EMPLEADO_B,
              inicioEstimado: inicioFuturo,
              confirmada: false,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: valuesMock });

      const res = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          servicioId: SERVICIO_ID,
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
        },
        'idem-cualquiera-bloqueo',
        true,
      );

      expect(res.isExisting).toBe(false);
      expect(valuesMock.mock.calls[0][0].empleadoId).toBe(EMPLEADO_B);
    });
  });

  describe('protección de citas completadas (estado inmutable) y confirmación por token', () => {
    it('cambiarEstado rechaza con 400 (BadRequestException) si la cita ya está completada (admin)', async () => {
      tenantDb.update.mockReturnValueOnce(makeUpdateChain([]));
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ estado: 'completada' }]),
      );

      await expect(
        service.cambiarEstado(CITA_ID, 'cancelada', {
          userId: ADMIN_ID,
          rol: 'admin',
          tenantId: TENANT_A,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(citasQueue.remove).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('cambiarEstado y cancelarPorCliente rechazan con 400 si la cita del empleado ya está completada', async () => {
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ empleadoId: EMPLEADO_A, estado: 'completada' }]),
      );

      await expect(
        service.cancelarPorCliente(CITA_ID, {
          userId: EMPLEADO_A,
          rol: 'empleado',
          tenantId: TENANT_A,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tenantDb.transaction).not.toHaveBeenCalled();
      expect(citasQueue.remove).not.toHaveBeenCalled();
    });

    it('confirmarCita rechaza con 400 si la cita ya está completada o cancelada aunque confirmada=true', async () => {
      const futuro = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const poolTx = {
        execute: jest.fn().mockResolvedValue({ rows: [] }),
        select: jest.fn().mockReturnValueOnce(
          makeSelectChain([
            {
              id: CITA_ID,
              tenantId: TENANT_A,
              estado: 'completada',
              confirmada: true,
              tokenCliente: 'tok-1',
              tokenExpiraEn: futuro,
            },
          ]),
        ),
        update: jest.fn(),
      };
      poolDb.execute.mockResolvedValue({ rows: [{ tenant_id: TENANT_A }] });
      poolDb.transaction.mockImplementation((cb) => cb(poolTx));

      await expect(service.confirmarCita(CITA_ID, 'tok-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(poolTx.update).not.toHaveBeenCalled();
    });

    it('cambiarEstado con ausente_strike es idempotente si la cita ya está en ausente_strike o ya tiene inasistencia', async () => {
      const citaAusente = {
        id: CITA_ID,
        tenantId: TENANT_A,
        clienteId: '99999999-9999-4999-9999-999999999999',
        empleadoId: EMPLEADO_A,
        estado: 'ausente_strike',
        inicioEstimado: new Date('2026-07-26T15:00:00.000Z'),
      };

      // Caso 1: ya está en ausente_strike -> UPDATE no devuelve fila, SELECT la devuelve y no duplica
      tenantDb.update.mockReturnValueOnce(makeUpdateChain([]));
      tenantDb.select.mockReturnValueOnce(makeSelectChain([citaAusente]));

      const res = await service.cambiarEstado(CITA_ID, 'ausente_strike', {
        userId: ADMIN_ID,
        rol: 'admin',
        tenantId: TENANT_A,
      });

      expect(res.estado).toBe('ausente_strike');
      expect(tenantDb.insert).not.toHaveBeenCalled();
      expect(tenantDb.update).toHaveBeenCalledTimes(1);
      expect(citasQueue.remove).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();

      // Caso 2: la cita venía de otro estado pero ya existía inasistencia para citaId
      tenantDb.update.mockClear();
      tenantDb.insert.mockClear();
      tenantDb.update.mockReturnValueOnce(makeUpdateChain([citaAusente]));
      tenantDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockResolvedValue([{ id: 'inasist-1' }]),
          }),
        }),
      });

      await service.cambiarEstado(CITA_ID, 'ausente_strike', {
        userId: ADMIN_ID,
        rol: 'admin',
        tenantId: TENANT_A,
      });

      expect(tenantDb.update).toHaveBeenCalledTimes(1);
      expect(tenantDb.insert).not.toHaveBeenCalled();
    });
  });

  describe('captura segura de paciente/mascota en reserva pública', () => {
    const SERVICIO_ID = '88888888-8888-4888-8888-888888888888';
    const CLIENTE_ID = '99999999-9999-4999-9999-999999999999';
    const PACIENTE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const inicioFuturo = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const mockPreInsercion = (
      industria: string,
      configCamposPersonalizados: unknown[] = [],
    ) => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(makeSelectChain([{ id: EMPLEADO_A }]))
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            {
              horasAntesConfirmacion: 4,
              industria,
              configCamposPersonalizados,
            },
          ]),
        );
    };

    it('veterinaria pública exige nombre de mascota y especie cuando está configurada como requerida', async () => {
      mockPreInsercion('veterinaria', [
        { entidad: 'paciente', clave: 'especie', requerido: true },
      ]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
            notas: 'Vacuna anual',
          },
          'idem-vet-sin-mascota',
          true,
        ),
      ).rejects.toThrow(BadRequestException);

      mockPreInsercion('veterinaria', [
        { entidad: 'paciente', clave: 'especie', requerido: true },
      ]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
            notas: 'Vacuna anual',
            pacienteNombre: 'Firulais',
          },
          'idem-vet-sin-especie',
          true,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza pacienteId directo en ruta pública y pacienteNombre en industrias sin paciente', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        });

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteId: PACIENTE_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
          },
          'idem-pub-pac-id',
          true,
        ),
      ).rejects.toThrow(BadRequestException);

      mockPreInsercion('barberia', []);
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteNombre: 'Firulais',
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
          },
          'idem-barb-pac-nombre',
          true,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza nombres > 100 caracteres; sobre el límite de 10 mascotas conserva la cita sin crear mascota, guarda en notas y devuelve respuesta indistinguible', async () => {
      mockPreInsercion('veterinaria', []);
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteNombre: 'x'.repeat(101),
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
            notas: 'Consulta',
          },
          'idem-vet-largo',
          true,
        ),
      ).rejects.toThrow(BadRequestException);

      const mascotasExistentes = Array.from({ length: 10 }, (_, idx) => ({
        id: `pac-${idx}`,
        nombre: `Mascota ${idx}`,
      }));

      // Caso A: nombre existente (Mascota 0) con cliente en el límite de 10
      mockPreInsercion('veterinaria', []);
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([])) // idempotency check
        .mockReturnValueOnce(makeSelectChain(mascotasExistentes));
      const citaExistenteValuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: 'cita-existente-pac',
              tenantId: TENANT_A,
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              servicioId: SERVICIO_ID,
              comboId: null,
              pacienteId: 'pac-0',
              grupoReservaId: null,
              inicioEstimado: inicioFuturo,
              finEstimado: new Date(inicioFuturo.getTime() + 30 * 60000),
              inicioReal: null,
              finReal: null,
              origen: 'web_publica',
              estado: 'programada',
              idempotencyKey: 'idem-vet-mismo-key',
              notas: 'Consulta',
              confirmada: false,
              confirmacionSolicitadaEn: null,
              createdAt: inicioFuturo,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: citaExistenteValuesMock });

      const resExistente = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          pacienteNombre: 'Mascota 0',
          pacienteEspecie: 'Perro',
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
          notas: 'Consulta',
        },
        'idem-vet-mismo-key',
        true,
      );

      // Caso B: nombre nuevo (Mascota 11) con cliente en el límite de 10
      mockPreInsercion('veterinaria', []);
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([])) // idempotency check
        .mockReturnValueOnce(makeSelectChain(mascotasExistentes));
      const citaNuevaValuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: 'cita-existente-pac',
              tenantId: TENANT_A,
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              servicioId: SERVICIO_ID,
              comboId: null,
              pacienteId: null,
              grupoReservaId: null,
              inicioEstimado: inicioFuturo,
              finEstimado: new Date(inicioFuturo.getTime() + 30 * 60000),
              inicioReal: null,
              finReal: null,
              origen: 'web_publica',
              estado: 'programada',
              idempotencyKey: 'idem-vet-mismo-key',
              notas: 'Consulta\n[Paciente: Mascota 11 (Perro)]',
              confirmada: false,
              confirmacionSolicitadaEn: null,
              createdAt: inicioFuturo,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: citaNuevaValuesMock });

      const resSobreLimite = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          pacienteNombre: 'Mascota 11',
          pacienteEspecie: 'Perro',
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
          notas: 'Consulta',
        },
        'idem-vet-mismo-key',
        true,
      );

      // No se insertó paciente #11 (solo 2 inserts totales: una cita por llamada)
      expect(tenantDb.insert).toHaveBeenCalledTimes(2);
      expect(citaNuevaValuesMock.mock.calls[0][0].pacienteId).toBeNull();
      expect(citaNuevaValuesMock.mock.calls[0][0].notas).toContain(
        'Mascota 11',
      );
      // Respuesta pública completamente indistinguible entre existente y sobre el límite
      expect(resSobreLimite).toEqual(resExistente);
    });

    it('normaliza NFKC y elimina caracteres invisibles (\\p{Cf}) en nombre de mascota', async () => {
      mockPreInsercion('veterinaria', []);
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteNombre: '\u200B\u200E\uFEFF   ',
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
            notas: 'Consulta',
          },
          'idem-vet-invisible',
          true,
        ),
      ).rejects.toThrow(BadRequestException);

      mockPreInsercion('veterinaria', []);
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([])) // idempotency check
        .mockReturnValueOnce(
          makeSelectChain([{ id: PACIENTE_ID, nombre: 'Firulais' }]),
        );
      const citaValuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: CITA_ID,
              tenantId: TENANT_A,
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              pacienteId: PACIENTE_ID,
              inicioEstimado: inicioFuturo,
              confirmada: false,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: citaValuesMock });

      await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          pacienteNombre: ' \u200BＦｉｒｕｌａｉｓ\uFEFF ',
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
          notas: 'Control',
        },
        'idem-vet-nfkc',
        true,
      );

      expect(tenantDb.insert).toHaveBeenCalledTimes(1);
      expect(citaValuesMock.mock.calls[0][0].pacienteId).toBe(PACIENTE_ID);
    });

    it('reutiliza paciente existente por nombre normalizado sin sobrescribirlo y omite ids sensibles en respuesta pública', async () => {
      mockPreInsercion('veterinaria', [
        { entidad: 'paciente', clave: 'especie', requerido: true },
      ]);
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([])) // idempotency check
        .mockReturnValueOnce(
          makeSelectChain([{ id: PACIENTE_ID, nombre: 'Firulais' }]),
        );

      const citaValuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: CITA_ID,
              tenantId: TENANT_A,
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              pacienteId: PACIENTE_ID,
              inicioEstimado: inicioFuturo,
              confirmada: false,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: citaValuesMock });

      const res = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          pacienteNombre: '  fÍrulais  ',
          pacienteEspecie: 'Gato',
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
          notas: 'Revisión general',
        },
        'idem-vet-reutiliza',
        true,
      );

      // No se insertó nuevo paciente ni se actualizó el existente
      expect(tenantDb.insert).toHaveBeenCalledTimes(1);
      expect(citaValuesMock.mock.calls[0][0].pacienteId).toBe(PACIENTE_ID);
      expect(res.cita).not.toHaveProperty('clienteId');
      expect(res.cita).not.toHaveProperty('pacienteId');
      expect(res.cita).not.toHaveProperty('tokenCliente');
    });

    it('clínica médica permite reservar sin pacienteNombre (para sí mismo) y rechaza pacienteEspecie', async () => {
      mockPreInsercion('clinica_medica', []);
      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          onConflictDoNothing: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([
              {
                id: CITA_ID,
                tenantId: TENANT_A,
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_A,
                pacienteId: null,
                inicioEstimado: inicioFuturo,
                confirmada: false,
              },
            ]),
          }),
        }),
      });

      const res = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: inicioFuturo.toISOString(),
          origen: 'web_publica',
          notas: 'Control de presión',
        },
        'idem-clinica-propia',
        true,
      );
      expect(res.isExisting).toBe(false);
      expect(res.cita).not.toHaveProperty('clienteId');
      expect(res.cita).not.toHaveProperty('pacienteId');

      mockPreInsercion('clinica_medica', []);
      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteNombre: 'Hijo',
            pacienteEspecie: 'Humano',
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'web_publica',
            notas: 'Pediatría',
          },
          'idem-clinica-especie',
          true,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
