import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PgDialect } from 'drizzle-orm/pg-core';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { HorariosService, MAX_DIAS_EMISION_BLOQUEO } from './horarios.service';
import { HorariosController } from './horarios.controller';
import {
  calcularAlmuerzoEfectivo,
  calcularMaxRetrasoMinutos,
  obtenerDiaSemanaPanama,
  resolverHorarioEfectivoDia,
  validarRangoEnHorarioEfectivo,
} from './horario-efectivo.util';
import { AGENDA_ACTUALIZADA } from '../common/events/agenda-actualizada.event';
import { CreateBloqueoDto } from './dto/create-bloqueo.dto';
import { UpsertHorarioSemanalDto } from './dto/upsert-horario-semanal.dto';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import * as tenantUtils from '../database/tenant/tenant.utils';
import { AuditService } from '../audit/audit.service';

describe('HorariosService - aislamiento multi-tenant', () => {
  let service: HorariosService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    delete: jest.Mock;
    transaction: jest.Mock;
    query: {
      horarios: { findMany: jest.Mock };
      horariosLocal: { findMany: jest.Mock };
      citas: { findMany: jest.Mock };
      bloqueosTemporales: { findMany: jest.Mock; findFirst: jest.Mock };
    };
  };
  let poolDb: { execute: jest.Mock };
  let eventEmitter: { emit: jest.Mock };
  let auditService: { logAction: jest.Mock };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const EMPLEADO_OTRO_TENANT = '22222222-2222-4222-8222-222222222222';

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(rows),
    }),
  });

  beforeEach(async () => {
    tenantDb = {
      select: jest.fn().mockReturnValue(makeSelectChain([])),
      insert: jest.fn(),
      delete: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tenantDb)),
      query: {
        horarios: { findMany: jest.fn().mockResolvedValue([]) },
        horariosLocal: { findMany: jest.fn().mockResolvedValue([]) },
        citas: { findMany: jest.fn().mockResolvedValue([]) },
        bloqueosTemporales: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue(undefined),
        },
      },
    };
    poolDb = { execute: jest.fn() };
    eventEmitter = { emit: jest.fn() };
    auditService = { logAction: jest.fn().mockResolvedValue(undefined) };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HorariosService,
        { provide: DRIZZLE_POOL_DB, useValue: poolDb },
        { provide: EventEmitter2, useValue: eventEmitter },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<HorariosService>(HorariosService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('setHorarioSemanal rechaza con 404 si empleadoId pertenece a otro negocio o está inactivo', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([]));

    await expect(
      service.setHorarioSemanal(EMPLEADO_OTRO_TENANT, {
        dias: [
          {
            diaSemana: 'lunes',
            horaInicio: '09:00',
            horaFin: '18:00',
          },
        ],
      }),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.delete).not.toHaveBeenCalled();
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('createBloqueo rechaza con 404 si empleadoId pertenece a otro negocio o está inactivo', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([]));

    await expect(
      service.createBloqueo({
        empleadoId: EMPLEADO_OTRO_TENANT,
        inicio: '2026-12-10T10:00:00.000Z',
        fin: '2026-12-10T11:00:00.000Z',
        tipo: 'emergencia',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('getDisponibilidad consulta el día completo de Panamá (05:00Z a 05:00Z del día siguiente)', async () => {
    poolDb.execute.mockResolvedValueOnce({ rows: [{ tenant_id: TENANT_ID }] });
    jest
      .spyOn(tenantUtils, 'runInTenantScope')
      .mockImplementation(async (_db, _tid, cb) => cb(tenantDb as any));
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([
        {
          id: EMPLEADO_OTRO_TENANT,
          rol: 'empleado',
          activo: true,
          recibeReservas: true,
        },
      ]),
    );
    tenantDb.query.horarios.findMany.mockResolvedValueOnce([
      {
        diaSemana: 'lunes',
        horaInicio: '09:00:00',
        horaFin: '22:00:00',
        horaAlmuerzoInicio: null,
        horaAlmuerzoFin: null,
      },
    ]);

    const res = await service.getDisponibilidad(
      EMPLEADO_OTRO_TENANT,
      '2026-12-07',
    );
    expect(res.disponible).toBe(true);

    const citasCall = tenantDb.query.citas.findMany.mock.calls[0][0];
    const compiled = new PgDialect().sqlToQuery(citasCall.where);
    const paramStrings = compiled.params.map((p) =>
      p instanceof Date ? p.toISOString() : String(p),
    );

    expect(paramStrings).toContain('2026-12-07T05:00:00.000Z');
    expect(paramStrings).toContain('2026-12-08T05:00:00.000Z');
  });

  it('CreateBloqueoDto acepta vacaciones, permiso_personal, emergencia y mantenimiento y rechaza tipos inválidos', async () => {
    for (const tipo of [
      'vacaciones',
      'permiso_personal',
      'emergencia',
      'mantenimiento',
    ]) {
      const dto = plainToInstance(CreateBloqueoDto, {
        empleadoId: EMPLEADO_OTRO_TENANT,
        inicio: '2026-12-10T09:00:00.000Z',
        fin: '2026-12-10T18:00:00.000Z',
        tipo,
      });
      expect(await validate(dto)).toHaveLength(0);
    }

    const dtoInvalido = plainToInstance(CreateBloqueoDto, {
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-10T09:00:00.000Z',
      fin: '2026-12-10T18:00:00.000Z',
      tipo: 'tipo_inexistente',
    });
    const errors = await validate(dtoInvalido);
    expect(errors.some((e) => e.property === 'tipo')).toBe(true);

    const dtoLockReserva = plainToInstance(CreateBloqueoDto, {
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-10T09:00:00.000Z',
      fin: '2026-12-10T18:00:00.000Z',
      tipo: 'lock_reserva',
    });
    const lockErrors = await validate(dtoLockReserva);
    expect(lockErrors.some((e) => e.property === 'tipo')).toBe(true);
  });

  it('createBloqueo rechaza lock_reserva para evitar locks permanentes desde el endpoint', async () => {
    await expect(
      service.createBloqueo({
        empleadoId: EMPLEADO_OTRO_TENANT,
        inicio: '2026-12-10T09:00:00.000Z',
        fin: '2026-12-10T10:00:00.000Z',
        tipo: 'lock_reserva' as any,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('createBloqueo persiste tipos administrativos sin expiraEn para conservar historial y bloquear disponibilidad', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
    );
    const valuesMock = jest.fn().mockReturnValue({
      returning: jest.fn().mockResolvedValue([
        {
          id: 'blq-1',
          tipo: 'vacaciones',
          expiraEn: null,
        },
      ]),
    });
    tenantDb.insert.mockReturnValueOnce({ values: valuesMock });

    const res = await service.createBloqueo({
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-10T09:00:00.000Z',
      fin: '2026-12-10T18:00:00.000Z',
      tipo: 'vacaciones',
      motivo: 'Viaje',
    });

    expect(res.tipo).toBe('vacaciones');
    expect(valuesMock.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        tipo: 'vacaciones',
        expiraEn: null,
      }),
    );
  });

  it('createBloqueo emite AGENDA_ACTUALIZADA para todos los días de un bloqueo multi-día en hora de Panamá', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
    );
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([{ id: 'blq-multi' }]),
      }),
    });

    await service.createBloqueo({
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-10T09:00:00-05:00',
      fin: '2026-12-12T18:00:00-05:00',
      tipo: 'vacaciones',
    });

    expect(eventEmitter.emit).toHaveBeenCalledTimes(3);
    expect(eventEmitter.emit.mock.calls.map((c) => c[1])).toEqual([
      {
        tenantId: TENANT_ID,
        empleadoId: EMPLEADO_OTRO_TENANT,
        fecha: '2026-12-10',
      },
      {
        tenantId: TENANT_ID,
        empleadoId: EMPLEADO_OTRO_TENANT,
        fecha: '2026-12-11',
      },
      {
        tenantId: TENANT_ID,
        empleadoId: EMPLEADO_OTRO_TENANT,
        fecha: '2026-12-12',
      },
    ]);
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      AGENDA_ACTUALIZADA,
      expect.any(Object),
    );
  });

  it('createBloqueo que termina exactamente a medianoche de Panamá no emite evento para el día siguiente', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
    );
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([{ id: 'blq-midnight' }]),
      }),
    });

    await service.createBloqueo({
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-10T09:00:00-05:00',
      fin: '2026-12-11T00:00:00-05:00',
      tipo: 'permiso_personal',
    });

    expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
    expect(eventEmitter.emit).toHaveBeenCalledWith(AGENDA_ACTUALIZADA, {
      tenantId: TENANT_ID,
      empleadoId: EMPLEADO_OTRO_TENANT,
      fecha: '2026-12-10',
    });
  });

  it('createBloqueo acota la emisión de eventos al límite MAX_DIAS_EMISION_BLOQUEO en bloqueos muy largos', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
    );
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([{ id: 'blq-long' }]),
      }),
    });

    await service.createBloqueo({
      empleadoId: EMPLEADO_OTRO_TENANT,
      inicio: '2026-12-01T08:00:00-05:00',
      fin: '2027-04-01T18:00:00-05:00',
      tipo: 'vacaciones',
    });

    expect(eventEmitter.emit).toHaveBeenCalledTimes(MAX_DIAS_EMISION_BLOQUEO);
    expect(eventEmitter.emit.mock.calls[0][1].fecha).toBe('2026-12-01');
  });

  describe('deleteBloqueo', () => {
    const BLOQUEO_ID = '33333333-3333-4333-8333-333333333333';

    it('HorariosController.deleteBloqueo está restringido exclusivamente a admin', () => {
      const method = Object.getOwnPropertyDescriptor(
        HorariosController.prototype,
        'deleteBloqueo',
      )?.value as object;
      const roles = Reflect.getMetadata(ROLES_KEY, method);
      expect(roles).toEqual(['admin']);
    });

    it('rechaza con 404 si el bloqueo no existe o pertenece a otro negocio', async () => {
      tenantDb.query.bloqueosTemporales.findFirst.mockResolvedValueOnce(
        undefined,
      );

      await expect(
        service.deleteBloqueo(BLOQUEO_ID, 'admin-1', '127.0.0.1', 'jest'),
      ).rejects.toThrow(NotFoundException);

      expect(tenantDb.delete).not.toHaveBeenCalled();
      expect(auditService.logAction).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('rechaza con 400 si el bloqueo es de tipo lock_reserva', async () => {
      tenantDb.query.bloqueosTemporales.findFirst.mockResolvedValueOnce({
        id: BLOQUEO_ID,
        tenantId: TENANT_ID,
        empleadoId: EMPLEADO_OTRO_TENANT,
        tipo: 'lock_reserva',
        inicio: new Date('2026-12-10T14:00:00Z'),
        fin: new Date('2026-12-10T15:00:00Z'),
      });

      await expect(
        service.deleteBloqueo(BLOQUEO_ID, 'admin-1', '127.0.0.1', 'jest'),
      ).rejects.toThrow(BadRequestException);

      expect(tenantDb.delete).not.toHaveBeenCalled();
      expect(auditService.logAction).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('elimina el bloqueo administrativo, registra auditoría y emite AGENDA_ACTUALIZADA en el rango', async () => {
      const inicio = new Date('2026-12-10T09:00:00-05:00');
      const fin = new Date('2026-12-11T18:00:00-05:00');
      const bloqueo = {
        id: BLOQUEO_ID,
        tenantId: TENANT_ID,
        empleadoId: EMPLEADO_OTRO_TENANT,
        tipo: 'vacaciones',
        inicio,
        fin,
        notas: 'Viaje',
      };

      tenantDb.query.bloqueosTemporales.findFirst.mockResolvedValueOnce(
        bloqueo,
      );
      tenantDb.delete.mockReturnValueOnce({
        where: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([bloqueo]),
        }),
      });

      const res = await service.deleteBloqueo(
        BLOQUEO_ID,
        'admin-1',
        '10.0.0.1',
        'jest-agent',
      );

      expect(res).toEqual({ success: true, id: BLOQUEO_ID });
      expect(auditService.logAction).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          usuarioId: 'admin-1',
          tablaAfectada: 'bloqueos_temporales',
          registroId: BLOQUEO_ID,
          accion: 'eliminar_bloqueo',
          ipOrigen: '10.0.0.1',
          userAgent: 'jest-agent',
        }),
      );
      expect(eventEmitter.emit).toHaveBeenCalledTimes(2);
      expect(eventEmitter.emit.mock.calls.map((c) => c[1])).toEqual([
        {
          tenantId: TENANT_ID,
          empleadoId: EMPLEADO_OTRO_TENANT,
          fecha: '2026-12-10',
        },
        {
          tenantId: TENANT_ID,
          empleadoId: EMPLEADO_OTRO_TENANT,
          fecha: '2026-12-11',
        },
      ]);
    });
  });

  describe('regla centralizada y herencia de horario del local', () => {
    const horarioLocalLunes = {
      diaSemana: 'lunes' as const,
      horaInicio: '08:00:00',
      horaFin: '17:00:00',
      horaAlmuerzoInicio: '12:00:00',
      horaAlmuerzoFin: '13:00:00',
      activo: true,
    };

    it('resolverHorarioEfectivoDia hereda el horario del local cuando el empleado no tiene filas propias', () => {
      const resLunes = resolverHorarioEfectivoDia(
        [],
        [horarioLocalLunes],
        'lunes',
      );
      expect(resLunes).toEqual({
        fuente: 'local',
        horario: horarioLocalLunes,
      });

      const resMartes = resolverHorarioEfectivoDia(
        [],
        [horarioLocalLunes],
        'martes',
      );
      expect(resMartes).toEqual({
        fuente: 'local',
        horario: null,
      });
    });

    it('resolverHorarioEfectivoDia devuelve ninguno cuando ni empleado ni local tienen horario', () => {
      expect(resolverHorarioEfectivoDia([], [], 'lunes')).toEqual({
        fuente: 'ninguno',
        horario: null,
      });
    });

    it('resolverHorarioEfectivoDia respeta el día inactivo propio o ausente cuando el empleado tiene filas propias', () => {
      // Caso 1: fila propia del lunes marcada explícitamente inactiva
      const resInactivo = resolverHorarioEfectivoDia(
        [{ ...horarioLocalLunes, activo: false }],
        [horarioLocalLunes],
        'lunes',
      );
      expect(resInactivo).toEqual({ fuente: 'empleado', horario: null });

      // Caso 2: empleado solo tiene fila propia el martes; el lunes NO hereda del local
      const resAusente = resolverHorarioEfectivoDia(
        [{ ...horarioLocalLunes, diaSemana: 'martes', activo: true }],
        [horarioLocalLunes],
        'lunes',
      );
      expect(resAusente).toEqual({ fuente: 'empleado', horario: null });
    });

    it('getDisponibilidad hereda el horario del local cuando el empleado no tiene filas propias', async () => {
      poolDb.execute.mockResolvedValueOnce({
        rows: [{ tenant_id: TENANT_ID }],
      });
      jest
        .spyOn(tenantUtils, 'runInTenantScope')
        .mockImplementation(async (_db, _tid, cb) => cb(tenantDb as any));

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([
          {
            id: EMPLEADO_OTRO_TENANT,
            rol: 'empleado',
            activo: true,
            recibeReservas: true,
          },
        ]),
      );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([]);
      tenantDb.query.horariosLocal.findMany.mockResolvedValueOnce([
        horarioLocalLunes,
      ]);

      const res = await service.getDisponibilidad(
        EMPLEADO_OTRO_TENANT,
        '2026-12-07',
      );

      expect(res.disponible).toBe(true);
      expect(res.jornada).toEqual({ inicio: '08:00:00', fin: '17:00:00' });
      expect(res.almuerzo).toEqual({
        inicioMinutos: 720,
        finMinutos: 780,
        strInicio: '12:00',
        strFin: '13:00',
      });
    });

    it('getDisponibilidad devuelve no disponible si el empleado tiene día inactivo propio aunque haya horario del local', async () => {
      poolDb.execute.mockResolvedValueOnce({
        rows: [{ tenant_id: TENANT_ID }],
      });
      jest
        .spyOn(tenantUtils, 'runInTenantScope')
        .mockImplementation(async (_db, _tid, cb) => cb(tenantDb as any));

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([
          {
            id: EMPLEADO_OTRO_TENANT,
            rol: 'empleado',
            activo: true,
            recibeReservas: true,
          },
        ]),
      );
      tenantDb.query.horarios.findMany.mockResolvedValueOnce([
        { ...horarioLocalLunes, activo: false },
      ]);
      tenantDb.query.horariosLocal.findMany.mockResolvedValueOnce([
        horarioLocalLunes,
      ]);

      const res = await service.getDisponibilidad(
        EMPLEADO_OTRO_TENANT,
        '2026-12-07',
      );
      expect(res).toEqual({
        disponible: false,
        jornada: null,
        ocupados: [],
        almuerzo: null,
      });
    });

    it('getDisponibilidad no ofrece turnos cuando recibeReservas=false', async () => {
      poolDb.execute.mockResolvedValueOnce({
        rows: [{ tenant_id: TENANT_ID }],
      });
      jest
        .spyOn(tenantUtils, 'runInTenantScope')
        .mockImplementation(async (_db, _tid, cb) => cb(tenantDb as any));

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([
          {
            id: EMPLEADO_OTRO_TENANT,
            rol: 'empleado',
            activo: true,
            recibeReservas: false,
          },
        ]),
      );

      const res = await service.getDisponibilidad(
        EMPLEADO_OTRO_TENANT,
        '2026-12-07',
      );
      expect(res).toEqual({
        disponible: false,
        jornada: null,
        ocupados: [],
        almuerzo: null,
      });
      expect(tenantDb.query.horarios.findMany).not.toHaveBeenCalled();
    });

    it('setHorarioLocal valida fin > inicio, almuerzo dentro de jornada, días duplicados y formato HH:mm', async () => {
      const dtoInvalidoFormat = plainToInstance(UpsertHorarioSemanalDto, {
        dias: [{ diaSemana: 'lunes', horaInicio: '9:00', horaFin: '18:00' }],
      });
      expect(await validate(dtoInvalidoFormat)).not.toHaveLength(0);

      await expect(
        service.setHorarioLocal({
          dias: [{ diaSemana: 'lunes', horaInicio: '18:00', horaFin: '09:00' }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.setHorarioLocal({
          dias: [
            {
              diaSemana: 'lunes',
              horaInicio: '09:00',
              horaFin: '17:00',
              horaAlmuerzoInicio: '16:30',
              horaAlmuerzoFin: '17:30',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.setHorarioLocal({
          dias: [
            { diaSemana: 'lunes', horaInicio: '09:00', horaFin: '17:00' },
            { diaSemana: 'lunes', horaInicio: '10:00', horaFin: '18:00' },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('setHorarioLocal reemplaza los días dentro de una transacción del tenant', async () => {
      const whereMock = jest.fn().mockResolvedValue(undefined);
      const valuesMock = jest.fn().mockResolvedValue(undefined);
      tenantDb.delete.mockReturnValueOnce({ where: whereMock });
      tenantDb.insert.mockReturnValueOnce({ values: valuesMock });

      const res = await service.setHorarioLocal({
        dias: [
          {
            diaSemana: 'lunes',
            horaInicio: '09:00',
            horaFin: '18:00',
            horaAlmuerzoInicio: '13:00',
            horaAlmuerzoFin: '14:00',
          },
        ],
      });

      expect(res.message).toContain('Horario del local actualizado');
      expect(tenantDb.delete).toHaveBeenCalledTimes(1);
      expect(valuesMock).toHaveBeenCalledWith([
        {
          tenantId: TENANT_ID,
          diaSemana: 'lunes',
          horaInicio: '09:00',
          horaFin: '18:00',
          horaAlmuerzoInicio: '13:00',
          horaAlmuerzoFin: '14:00',
          activo: true,
        },
      ]);
    });

    it('deleteHorarioSemanal valida pertenencia del empleado y borra solo sus filas propias', async () => {
      tenantDb.select.mockReturnValueOnce(makeSelectChain([]));
      await expect(
        service.deleteHorarioSemanal(EMPLEADO_OTRO_TENANT),
      ).rejects.toThrow(NotFoundException);

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
      );
      const whereMock = jest.fn().mockResolvedValue(undefined);
      tenantDb.delete.mockReturnValueOnce({ where: whereMock });

      const res = await service.deleteHorarioSemanal(EMPLEADO_OTRO_TENANT);
      expect(res.message).toContain('heredará el del local');
      expect(tenantDb.delete).toHaveBeenCalledTimes(1);
    });

    it('HorariosController restringe escritura de horario local y borrado propio solo a rol admin', () => {
      const getMethod = (
        name: 'setHorarioLocal' | 'getHorarioLocal' | 'deleteHorarioSemanal',
      ) =>
        Object.getOwnPropertyDescriptor(HorariosController.prototype, name)
          ?.value as object;

      const postLocalRoles = Reflect.getMetadata(
        ROLES_KEY,
        getMethod('setHorarioLocal'),
      );
      const getLocalRoles = Reflect.getMetadata(
        ROLES_KEY,
        getMethod('getHorarioLocal'),
      );
      const deleteEmpleadoRoles = Reflect.getMetadata(
        ROLES_KEY,
        getMethod('deleteHorarioSemanal'),
      );

      expect(postLocalRoles).toEqual(['admin']);
      expect(deleteEmpleadoRoles).toEqual(['admin']);
      expect(getLocalRoles).toEqual(['admin', 'empleado', 'recepcion']);
    });

    it('setHorarioSemanal y setHorarioLocal omiten validación de horas y almuerzo cuando activo es false', async () => {
      const dtoInactivoConHorasInvalidas = {
        dias: [
          {
            diaSemana: 'lunes' as const,
            activo: false,
            horaInicio: '18:00',
            horaFin: '09:00',
            horaAlmuerzoInicio: '13:00',
          },
          {
            diaSemana: 'martes' as const,
            activo: false,
            horaInicio: '09:00',
            horaFin: '12:00',
            horaAlmuerzoInicio: '15:00',
            horaAlmuerzoFin: '14:00',
          },
        ],
      };

      const dtoInstance = plainToInstance(
        UpsertHorarioSemanalDto,
        dtoInactivoConHorasInvalidas,
      );
      expect(await validate(dtoInstance)).toHaveLength(0);

      tenantDb.select.mockReturnValueOnce(
        makeSelectChain([{ id: EMPLEADO_OTRO_TENANT }]),
      );
      tenantDb.delete.mockReturnValueOnce({
        where: jest.fn().mockResolvedValue(undefined),
      });
      const valuesEmpleadoMock = jest.fn().mockResolvedValue(undefined);
      tenantDb.insert.mockReturnValueOnce({ values: valuesEmpleadoMock });

      await expect(
        service.setHorarioSemanal(
          EMPLEADO_OTRO_TENANT,
          dtoInactivoConHorasInvalidas,
        ),
      ).resolves.toEqual({
        message: 'Horario semanal actualizado correctamente.',
      });

      expect(valuesEmpleadoMock).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            diaSemana: 'lunes',
            activo: false,
          }),
          expect.objectContaining({
            diaSemana: 'martes',
            activo: false,
          }),
        ]),
      );

      tenantDb.delete.mockReturnValueOnce({
        where: jest.fn().mockResolvedValue(undefined),
      });
      const valuesLocalMock = jest.fn().mockResolvedValue(undefined);
      tenantDb.insert.mockReturnValueOnce({ values: valuesLocalMock });

      await expect(
        service.setHorarioLocal(dtoInactivoConHorasInvalidas),
      ).resolves.toEqual({
        message: 'Horario del local actualizado correctamente.',
      });

      // Sigue rechazando formato inválido en DTO aunque activo sea false
      const dtoFormatoInvalido = plainToInstance(UpsertHorarioSemanalDto, {
        dias: [
          {
            diaSemana: 'lunes',
            activo: false,
            horaInicio: '9:00',
            horaFin: '17:00',
          },
        ],
      });
      expect(await validate(dtoFormatoInvalido)).not.toHaveLength(0);
    });
  });

  describe('funciones puras de horario efectivo y almuerzo dinámico', () => {
    const horarioLunes = {
      diaSemana: 'lunes' as const,
      horaInicio: '09:00:00',
      horaFin: '18:00:00',
      horaAlmuerzoInicio: '12:00:00',
      horaAlmuerzoFin: '13:00:00',
      activo: true,
    };

    it('obtenerDiaSemanaPanama deriva el día según Panamá (-05:00), no UTC', () => {
      // 2026-12-08T03:30:00Z = lunes 2026-12-07 22:30 en Panamá (ya es martes en UTC)
      expect(obtenerDiaSemanaPanama(new Date('2026-12-08T03:30:00.000Z'))).toBe(
        'lunes',
      );
      expect(obtenerDiaSemanaPanama('2026-12-07')).toBe('lunes');
      expect(obtenerDiaSemanaPanama('2026-12-06')).toBe('domingo');
    });

    it('calcularMaxRetrasoMinutos toma el mayor retraso positivo del día', () => {
      const est1 = new Date('2026-12-07T14:00:00.000Z');
      const real1 = new Date('2026-12-07T14:15:00.000Z'); // +15m
      const est2 = new Date('2026-12-07T15:00:00.000Z');
      const real2 = new Date('2026-12-07T15:45:00.000Z'); // +45m
      const est3 = new Date('2026-12-07T16:00:00.000Z');
      const real3 = new Date('2026-12-07T15:55:00.000Z'); // adelantada, no cuenta

      expect(
        calcularMaxRetrasoMinutos([
          { inicioEstimado: est1, inicioReal: real1 },
          { inicioEstimado: est2, inicioReal: real2 },
          { inicioEstimado: est3, inicioReal: real3 },
          { inicioEstimado: est3, inicioReal: null },
        ]),
      ).toBe(45);
    });

    it('calcularAlmuerzoEfectivo desplaza por retraso y comprime contra horaFin', () => {
      expect(calcularAlmuerzoEfectivo(horarioLunes, 30)).toEqual({
        inicioMinutos: 750,
        finMinutos: 810,
        strInicio: '12:30',
        strFin: '13:30',
      });

      // Retraso de 330m empuja 12:00-13:00 a 17:30-18:30 -> comprimido a 17:30-18:00
      expect(calcularAlmuerzoEfectivo(horarioLunes, 330)).toEqual({
        inicioMinutos: 1050,
        finMinutos: 1080,
        strInicio: '17:30',
        strFin: '18:00',
      });

      // Retraso >= 360m empuja inicio >= horaFin -> desaparece
      expect(calcularAlmuerzoEfectivo(horarioLunes, 360)).toBeNull();
    });

    it('validarRangoEnHorarioEfectivo valida jornada HH:mm:ss, medianoche y almuerzo desplazado', () => {
      // Borde exacto inicio y fin
      expect(
        validarRangoEnHorarioEfectivo(
          new Date('2026-12-07T09:00:00-05:00'),
          new Date('2026-12-07T09:30:00-05:00'),
          horarioLunes,
        ),
      ).toEqual({ valido: true });
      expect(
        validarRangoEnHorarioEfectivo(
          new Date('2026-12-07T17:30:00-05:00'),
          new Date('2026-12-07T18:00:00-05:00'),
          horarioLunes,
        ),
      ).toEqual({ valido: true });

      // Cruza medianoche en Panamá
      expect(
        validarRangoEnHorarioEfectivo(
          new Date('2026-12-07T23:45:00-05:00'),
          new Date('2026-12-08T00:15:00-05:00'),
          { ...horarioLunes, horaFin: '23:59:00' },
        ),
      ).toEqual({ valido: false, motivo: 'cruza_medianoche' });

      // Con retraso de 45 min, almuerzo pasa a 12:45-13:45: 12:00-12:30 cabe y 13:00-13:30 choca
      expect(
        validarRangoEnHorarioEfectivo(
          new Date('2026-12-07T12:00:00-05:00'),
          new Date('2026-12-07T12:30:00-05:00'),
          horarioLunes,
          45,
        ),
      ).toEqual({ valido: true });
      expect(
        validarRangoEnHorarioEfectivo(
          new Date('2026-12-07T13:00:00-05:00'),
          new Date('2026-12-07T13:30:00-05:00'),
          horarioLunes,
          45,
        ),
      ).toEqual({ valido: false, motivo: 'almuerzo' });
    });
  });
});
