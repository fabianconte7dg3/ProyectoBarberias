import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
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
    query: {
      horarios: { findMany: jest.Mock };
      horariosLocal: { findMany: jest.Mock };
    };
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
      query: {
        horarios: { findMany: jest.fn().mockResolvedValue([]) },
        horariosLocal: { findMany: jest.fn().mockResolvedValue([]) },
      },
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

    it('crearCita rechaza con 400 si pacienteId pertenece a otro cliente o falta clienteId', async () => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([
            {
              id: PACIENTE_ID,
              clienteId: '99999999-9999-4999-8999-999999999999',
            },
          ]),
        );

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
          'idem-ct-pac-otro-cli',
          false,
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ id: PACIENTE_ID, clienteId: CLIENTE_ID }]),
      );

      await expect(
        service.crearCita(
          {
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            pacienteId: PACIENTE_ID,
            inicioEstimado: inicioFuturo.toISOString(),
            origen: 'manual_admin',
          },
          'idem-ct-pac-sin-cli',
          false,
        ),
      ).rejects.toThrow(BadRequestException);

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

    it('crearCitasGrupales rechaza con 400 si algún pacienteId del grupo no pertenece al cliente de esa cita', async () => {
      const OTRO_CLIENTE_ID = '99999999-9999-4999-8999-999999999999';
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ id: OTRO_CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ id: PACIENTE_ID, clienteId: CLIENTE_ID }]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ id: PACIENTE_ID, clienteId: CLIENTE_ID }]),
        );

      await expect(
        service.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_A,
                servicioId: SERVICIO_ID,
                pacienteId: PACIENTE_ID,
                inicioEstimado: inicioFuturo.toISOString(),
                origen: 'manual_admin',
              },
              {
                clienteId: OTRO_CLIENTE_ID,
                empleadoId: EMPLEADO_B,
                servicioId: SERVICIO_ID,
                pacienteId: PACIENTE_ID,
                inicioEstimado: inicioFuturo.toISOString(),
                origen: 'manual_admin',
              },
            ],
          },
          'idem-grp-pac-ajeno',
          false,
        ),
      ).rejects.toThrow(BadRequestException);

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
      jest.useFakeTimers();
      try {
        // Lunes 2026-12-07 10:00 Panamá
        jest.setSystemTime(new Date('2026-12-07T15:00:00.000Z'));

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
          .mockReturnValueOnce(
            makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
          )
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(
            makeSelectChain([
              { horasAntesConfirmacion: 4, industria: 'barberia' },
            ]),
          );
        tenantDb.query.horarios.findMany.mockResolvedValueOnce([
          {
            diaSemana: 'lunes',
            horaInicio: '08:00:00',
            horaFin: '18:00:00',
            horaAlmuerzoInicio: null,
            horaAlmuerzoFin: null,
            activo: true,
          },
        ]);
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
      } finally {
        jest.useRealTimers();
      }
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
          .mockReturnValueOnce(
            makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
          )
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(makeSelectChain([]))
          .mockReturnValueOnce(
            makeSelectChain([
              { horasAntesConfirmacion: 4, industria: 'barberia' },
            ]),
          );
        tenantDb.query.horarios.findMany.mockResolvedValueOnce([
          {
            diaSemana: 'lunes',
            horaInicio: '09:00:00',
            horaFin: '18:00:00',
            horaAlmuerzoInicio: null,
            horaAlmuerzoFin: null,
            activo: true,
          },
        ]);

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
      jest.useFakeTimers();
      try {
        jest.setSystemTime(new Date('2026-12-06T15:00:00.000Z'));
        const inicioLunes = new Date('2026-12-07T15:00:00.000Z');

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
            makeSelectChain([
              { id: EMPLEADO_A, rol: 'empleado' },
              { id: EMPLEADO_B, rol: 'empleado' },
            ]),
          )
          .mockReturnValueOnce(
            makeSelectChain([
              {
                empleadoId: EMPLEADO_B,
                diaSemana: 'lunes',
                horaInicio: '08:00:00',
                horaFin: '18:00:00',
                horaAlmuerzoInicio: null,
                horaAlmuerzoFin: null,
                activo: true,
              },
            ]),
          )
          .mockReturnValueOnce(makeSelectChain([]))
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
                inicioEstimado: inicioLunes,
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
            inicioEstimado: inicioLunes.toISOString(),
            origen: 'web_publica',
          },
          'idem-cualquiera-bloqueo',
          true,
        );

        expect(res.isExisting).toBe(false);
        expect(valuesMock.mock.calls[0][0].empleadoId).toBe(EMPLEADO_B);
      } finally {
        jest.useRealTimers();
      }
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
    const inicioFuturo = new Date('2026-12-07T15:00:00.000Z');

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-06T15:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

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
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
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
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([
        {
          diaSemana: 'lunes',
          horaInicio: '08:00:00',
          horaFin: '18:00:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
          activo: true,
        },
      ]);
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

  describe('reglas de horario, roles y almuerzo en resolverEmpleadoId', () => {
    const SERVICIO_ID = '88888888-8888-4888-8888-888888888888';
    const CLIENTE_ID = '99999999-9999-4999-9999-999999999999';
    const RECEPCION_ID = '77777777-7777-4777-8777-777777777777';

    const horarioLunes = {
      diaSemana: 'lunes' as const,
      horaInicio: '09:00:00',
      horaFin: '18:00:00',
      horaAlmuerzoInicio: '12:00:00',
      horaAlmuerzoFin: '13:00:00',
      activo: true,
    };

    const mockInsertCitaOk = (empleadoId: string, inicio: Date) => {
      const valuesMock = jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: CITA_ID,
              tenantId: TENANT_A,
              empleadoId,
              inicioEstimado: inicio,
              finEstimado: new Date(inicio.getTime() + 30 * 60000),
              confirmada: false,
            },
          ]),
        }),
      });
      tenantDb.insert.mockReturnValueOnce({ values: valuesMock });
      return valuesMock;
    };

    const mockPublicPreClienteYServicio = (duracionMinutos = 30) => {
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
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos }]));
    };

    const mockInternaPreClienteYServicio = (duracionMinutos = 30) => {
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: CLIENTE_ID, bloqueado: false }]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos }]));
    };

    beforeEach(() => {
      jest.useFakeTimers();
      // Domingo 2026-12-06 10:00 Panamá -> reservas del lunes 2026-12-07 quedan en el futuro
      jest.setSystemTime(new Date('2026-12-06T15:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('reserva pública excluye rol recepcion (explícito y sin empleadoId) y permite rol admin', async () => {
      // 1. Explícito a recepción -> ConflictException
      mockPublicPreClienteYServicio();
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ id: RECEPCION_ID, rol: 'recepcion' }]),
      );

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: RECEPCION_ID,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T10:00:00',
            origen: 'web_publica',
          },
          'idem-rec-expl',
          true,
        ),
      ).rejects.toThrow(ConflictException);

      // 2. Sin empleadoId cuando solo hay recepción -> ConflictException
      mockPublicPreClienteYServicio();
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ id: RECEPCION_ID, rol: 'recepcion' }]),
      );

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T10:00:00',
            origen: 'web_publica',
          },
          'idem-rec-auto',
          true,
        ),
      ).rejects.toThrow('No hay empleados disponibles en ese horario.');

      // 3. Explícito a admin en horario -> permitido
      const inicioAdmin = new Date('2026-12-07T10:00:00-05:00');
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(makeSelectChain([{ id: ADMIN_ID, rol: 'admin' }]))
        .mockReturnValueOnce(makeSelectChain([])) // bloqueos
        .mockReturnValueOnce(makeSelectChain([])) // citasHoy
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);
      const valuesAdmin = mockInsertCitaOk(ADMIN_ID, inicioAdmin);

      const resAdmin = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: ADMIN_ID,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'web_publica',
        },
        'idem-admin-ok',
        true,
      );
      expect(resAdmin.isExisting).toBe(false);
      expect(valuesAdmin.mock.calls[0][0].empleadoId).toBe(ADMIN_ID);
    });

    it('reserva pública rechaza citas fuera de jornada o que cruzan la medianoche, y respeta día de Panamá bajo TZ=UTC', async () => {
      // 1. Antes de horaInicio (08:30-09:00 cuando inicia 09:00)
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([])) // bloqueos
        .mockReturnValueOnce(makeSelectChain([])); // citasHoy
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T08:30:00',
            origen: 'web_publica',
          },
          'idem-fuera-antes',
          true,
        ),
      ).rejects.toThrow(ConflictException);

      // 2. Desborda horaFin (17:45-18:15 cuando termina 18:00)
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T17:45:00',
            origen: 'web_publica',
          },
          'idem-fuera-despues',
          true,
        ),
      ).rejects.toThrow(ConflictException);

      // 3. Cruza medianoche (23:45-00:15 Panamá) aunque el día termine a 23:59
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([
        { ...horarioLunes, horaFin: '23:59:00' },
      ]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T23:45:00',
            origen: 'web_publica',
          },
          'idem-medianoche',
          true,
        ),
      ).rejects.toThrow(ConflictException);

      // 4. 2026-12-08T02:00:00.000Z es lunes 21:00 Panamá (martes en UTC): usa horario de lunes, no martes
      const inicioNocheLunes = new Date('2026-12-08T02:00:00.000Z');
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([
        {
          ...horarioLunes,
          diaSemana: 'lunes',
          horaInicio: '20:00:00',
          horaFin: '22:00:00',
          horaAlmuerzoInicio: null,
          horaAlmuerzoFin: null,
        },
        {
          ...horarioLunes,
          diaSemana: 'martes',
          activo: false,
        },
      ]);
      mockInsertCitaOk(EMPLEADO_A, inicioNocheLunes);

      const resPan = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: inicioNocheLunes.toISOString(),
          origen: 'web_publica',
        },
        'idem-panama-dow',
        true,
      );
      expect(resPan.isExisting).toBe(false);
    });

    it('reserva pública rechaza almuerzo fijo y respeta almuerzo desplazado por retraso del día', async () => {
      // 1. Sin retraso: 12:00-12:30 choca con almuerzo 12:00-13:00
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([])); // sin retraso
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T12:00:00',
            origen: 'web_publica',
          },
          'idem-alm-fijo',
          true,
        ),
      ).rejects.toThrow(/almuerzo/);

      // 2. Con retraso de 45 min en una cita del día: almuerzo se mueve a 12:45-13:45
      const citaRetrasada = [
        {
          inicioEstimado: new Date('2026-12-07T10:00:00-05:00'),
          inicioReal: new Date('2026-12-07T10:45:00-05:00'),
        },
      ];

      // 12:00-12:30 queda libre y se acepta
      const inicio1200 = new Date('2026-12-07T12:00:00-05:00');
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain(citaRetrasada))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);
      mockInsertCitaOk(EMPLEADO_A, inicio1200);

      const res1200 = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T12:00:00',
          origen: 'web_publica',
        },
        'idem-alm-despl-ok',
        true,
      );
      expect(res1200.isExisting).toBe(false);

      // 13:00-13:30 ahora cae dentro de 12:45-13:45 y se rechaza
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain(citaRetrasada));
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([horarioLunes]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T13:00:00',
            origen: 'web_publica',
          },
          'idem-alm-despl-fail',
          true,
        ),
      ).rejects.toThrow(/almuerzo/);
    });

    it('reserva pública hereda horario del local cuando el empleado no tiene filas propias y respeta sin horario como no disponible', async () => {
      // 1. Herencia del local (horarios=[] -> usa horariosLocal)
      const inicioLocal = new Date('2026-12-07T10:00:00-05:00');
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([]);
      tenantDb.query.horariosLocal.findMany.mockResolvedValueOnce([
        horarioLunes,
      ]);
      mockInsertCitaOk(EMPLEADO_A, inicioLocal);

      const resLocal = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'web_publica',
        },
        'idem-herencia-local',
        true,
      );
      expect(resLocal.isExisting).toBe(false);

      // 2. Sin horario propio ni del local (fuente 'ninguno') -> ConflictException en pública
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]));
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([]);
      tenantDb.query.horariosLocal.findMany.mockResolvedValueOnce([]);

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T10:00:00',
            origen: 'web_publica',
          },
          'idem-sin-horario-pub',
          true,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('petición interna con empleadoId explícito permite agendar fuera de horario y sin horario (sin cambios)', async () => {
      const inicioNoche = new Date('2026-12-07T22:00:00-05:00');
      mockInternaPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([])) // bloqueos
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      mockInsertCitaOk(EMPLEADO_A, inicioNoche);

      const res = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T22:00:00',
          origen: 'manual_admin',
        },
        'idem-interna-expl-fuera',
        false,
      );
      expect(res.isExisting).toBe(false);
      // No consultó horarios para petición interna con empleado explícito
      expect(tenantDb.query.horarios.findMany).not.toHaveBeenCalled();
    });

    it('petición interna sin empleadoId prefiere en horario, acepta sin horario como fallback, excluye recepción y nunca asigna fuera de horario', async () => {
      const EMPLEADO_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const inicio1000 = new Date('2026-12-07T10:00:00-05:00');

      // 1. Prefiere a EMPLEADO_B (en horario) aunque EMPLEADO_A (sin horario) aparezca primero
      mockInternaPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: RECEPCION_ID, rol: 'recepcion' },
            { id: EMPLEADO_A, rol: 'empleado' }, // sin horario (fuente ninguno)
            { id: EMPLEADO_B, rol: 'empleado' }, // en horario 09-18
          ]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ empleadoId: EMPLEADO_B, ...horarioLunes }]),
        ) // horarios
        .mockReturnValueOnce(makeSelectChain([])) // horariosLocal (EMPLEADO_A no tiene propias)
        .mockReturnValueOnce(makeSelectChain([])) // citasHoy
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.selectDistinct
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      const valuesPref = mockInsertCitaOk(EMPLEADO_B, inicio1000);

      await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'manual_admin',
        },
        'idem-int-prefiere',
        false,
      );
      expect(valuesPref.mock.calls[0][0].empleadoId).toBe(EMPLEADO_B);

      // 2. Si no hay nadie en horario, acepta a EMPLEADO_A (fuente 'ninguno'), nunca a EMPLEADO_C (horario conocido fuera de hora)
      const inicio2000 = new Date('2026-12-07T20:00:00-05:00');
      mockInternaPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: RECEPCION_ID, rol: 'recepcion' },
            { id: EMPLEADO_C, rol: 'empleado' }, // horario 09-18 (fuera)
            { id: EMPLEADO_A, rol: 'empleado' }, // fuente 'ninguno'
          ]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ empleadoId: EMPLEADO_C, ...horarioLunes }]),
        )
        .mockReturnValueOnce(makeSelectChain([])) // horariosLocal
        .mockReturnValueOnce(makeSelectChain([])) // citasHoy
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.selectDistinct
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      const valuesFallback = mockInsertCitaOk(EMPLEADO_A, inicio2000);

      await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T20:00:00',
          origen: 'manual_admin',
        },
        'idem-int-fallback',
        false,
      );
      expect(valuesFallback.mock.calls[0][0].empleadoId).toBe(EMPLEADO_A);

      // 3. Si solo hay empleados con horario conocido fuera de horario (o día inactivo), rechaza con ConflictException
      mockInternaPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: RECEPCION_ID, rol: 'recepcion' },
            { id: EMPLEADO_C, rol: 'empleado' },
          ]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ empleadoId: EMPLEADO_C, ...horarioLunes }]),
        )
        .mockReturnValueOnce(makeSelectChain([])); // citasHoy
      tenantDb.selectDistinct
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T20:00:00',
            origen: 'manual_admin',
          },
          'idem-int-fuera-rechaza',
          false,
        ),
      ).rejects.toThrow('No hay empleados disponibles en ese horario.');
    });

    it('crearCitasGrupales público valida horario por cada cita del grupo y revierte sin insertar si una falla', async () => {
      // Cita 1 válida (10:00-10:30), Cita 2 en almuerzo (12:00-12:30) -> rechaza antes de insertar Cita 2 y sin completar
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
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        // Cita 1
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_A, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]))
        // Cita 2
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([{ id: EMPLEADO_B, rol: 'empleado' }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      tenantDb.query.horarios.findMany
        .mockResolvedValueOnce([horarioLunes])
        .mockResolvedValueOnce([horarioLunes]);

      tenantDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([{ id: 'c1' }]),
        }),
      });

      await expect(
        service.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_A,
                servicioId: SERVICIO_ID,
                inicioEstimado: '2026-12-07T10:00:00',
                origen: 'web_publica',
              },
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_B,
                servicioId: SERVICIO_ID,
                inicioEstimado: '2026-12-07T12:00:00',
                origen: 'web_publica',
              },
            ],
          },
          'idem-grupo-alm',
          true,
        ),
      ).rejects.toThrow(/almuerzo/);
    });

    it('interruptor recibeReservas=false: rechaza pública explícita y grupal con ConflictException, pero permite asignación interna explícita', async () => {
      // 1. Pública explícita con recibeReservas=false -> ConflictException
      mockPublicPreClienteYServicio();
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([
          { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
        ]),
      );

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            empleadoId: EMPLEADO_A,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T10:00:00',
            origen: 'web_publica',
          },
          'idem-pub-off',
          true,
        ),
      ).rejects.toThrow(
        new ConflictException(
          'Este profesional no está recibiendo reservas en línea en este momento.',
        ),
      );

      // 2. Grupal pública falla si una persona tiene recibeReservas=false y revierte sin insertar la cita inválida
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
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([{ duracionMinutos: 30 }]))
        .mockReturnValueOnce(
          makeSelectChain([
            { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
          ]),
        );

      await expect(
        service.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_A,
                servicioId: SERVICIO_ID,
                inicioEstimado: '2026-12-07T10:00:00',
                origen: 'web_publica',
              },
              {
                clienteId: CLIENTE_ID,
                empleadoId: EMPLEADO_B,
                servicioId: SERVICIO_ID,
                inicioEstimado: '2026-12-07T11:00:00',
                origen: 'web_publica',
              },
            ],
          },
          'idem-grupo-off',
          true,
        ),
      ).rejects.toThrow(ConflictException);
      expect(tenantDb.insert).not.toHaveBeenCalled();

      // 3. Interna explícita con recibeReservas=false -> SÍ permite asignar
      const inicio1000 = new Date('2026-12-07T10:00:00-05:00');
      mockInternaPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
          ]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      mockInsertCitaOk(EMPLEADO_A, inicio1000);

      const resInterna = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'manual_admin',
        },
        'idem-interna-off-ok',
        false,
      );
      expect(resInterna.isExisting).toBe(false);
    });

    it('interruptor recibeReservas=false: "Cualquiera disponible" (público e interno) nunca lo elige y devuelve ConflictException si nadie queda', async () => {
      const inicio1000 = new Date('2026-12-07T10:00:00-05:00');

      // 1. Público: EMPLEADO_A tiene recibeReservas=false, elige a EMPLEADO_B
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
            { id: EMPLEADO_B, rol: 'empleado', recibeReservas: true },
          ]),
        )
        .mockReturnValueOnce(
          makeSelectChain([{ empleadoId: EMPLEADO_B, ...horarioLunes }]),
        )
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(
          makeSelectChain([
            { horasAntesConfirmacion: 4, industria: 'barberia' },
          ]),
        );
      tenantDb.selectDistinct
        .mockReturnValueOnce(makeSelectChain([]))
        .mockReturnValueOnce(makeSelectChain([]));
      const valuesPub = mockInsertCitaOk(EMPLEADO_B, inicio1000);

      await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'web_publica',
        },
        'idem-cualquiera-pub-skip',
        true,
      );
      expect(valuesPub.mock.calls[0][0].empleadoId).toBe(EMPLEADO_B);

      // 2. Interno sin empleadoId: tampoco elige al que tiene recibeReservas=false
      mockInternaPreClienteYServicio();
      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([
          { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
        ]),
      );

      await expect(
        service.crearCita(
          {
            clienteId: CLIENTE_ID,
            servicioId: SERVICIO_ID,
            inicioEstimado: '2026-12-07T10:00:00',
            origen: 'manual_admin',
          },
          'idem-cualquiera-int-none',
          false,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('bloquearTurno rechaza con ConflictException si recibeReservas=false y reintento idempotente devuelve cita previa', async () => {
      const poolTx = {
        execute: jest.fn().mockResolvedValue({ rows: [] }),
        select: jest
          .fn()
          .mockReturnValue(
            makeSelectChain([
              { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
            ]),
          ),
        delete: jest.fn(),
        insert: jest.fn(),
      };
      poolDb.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_A }] });
      poolDb.transaction.mockImplementationOnce((cb) => cb(poolTx));

      await expect(
        service.bloquearTurno(
          {
            empleadoId: EMPLEADO_A,
            inicio: '2026-12-07T10:00:00-05:00',
            fin: '2026-12-07T10:30:00-05:00',
          },
          'negocio-a',
        ),
      ).rejects.toThrow(ConflictException);
      expect(poolTx.insert).not.toHaveBeenCalled();

      // Reintento idempotente con la misma clave devuelve la cita ya creada aunque ahora esté apagado
      mockPublicPreClienteYServicio();
      tenantDb.select
        .mockReturnValueOnce(
          makeSelectChain([
            { id: EMPLEADO_A, rol: 'empleado', recibeReservas: false },
          ]),
        )
        .mockReturnValueOnce(
          makeSelectChain([
            {
              id: 'cita-previa-1',
              tenantId: TENANT_A,
              clienteId: CLIENTE_ID,
              empleadoId: EMPLEADO_A,
              servicioId: SERVICIO_ID,
              comboId: null,
              pacienteId: null,
              grupoReservaId: null,
              inicioEstimado: new Date('2026-12-07T10:00:00-05:00'),
              finEstimado: new Date('2026-12-07T10:30:00-05:00'),
              inicioReal: null,
              finReal: null,
              origen: 'web_publica',
              estado: 'programada',
              idempotencyKey: 'idem-retry-off',
              notas: null,
              confirmada: false,
              confirmacionSolicitadaEn: null,
              createdAt: new Date(),
            },
          ]),
        );

      const retried = await service.crearCita(
        {
          clienteId: CLIENTE_ID,
          empleadoId: EMPLEADO_A,
          servicioId: SERVICIO_ID,
          inicioEstimado: '2026-12-07T10:00:00',
          origen: 'web_publica',
        },
        'idem-retry-off',
        true,
      );
      expect(retried.isExisting).toBe(true);
      expect(retried.cita.id).toBe('cita-previa-1');
    });
  });
});
