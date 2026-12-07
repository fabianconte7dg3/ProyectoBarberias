import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PgDialect } from 'drizzle-orm/pg-core';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { HorariosService, MAX_DIAS_EMISION_BLOQUEO } from './horarios.service';
import { AGENDA_ACTUALIZADA } from '../common/events/agenda-actualizada.event';
import { CreateBloqueoDto } from './dto/create-bloqueo.dto';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import * as tenantUtils from '../database/tenant/tenant.utils';

describe('HorariosService - aislamiento multi-tenant', () => {
  let service: HorariosService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    delete: jest.Mock;
    transaction: jest.Mock;
    query: {
      horarios: { findMany: jest.Mock };
      citas: { findMany: jest.Mock };
      bloqueosTemporales: { findMany: jest.Mock };
    };
  };
  let poolDb: { execute: jest.Mock };
  let eventEmitter: { emit: jest.Mock };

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
        citas: { findMany: jest.fn().mockResolvedValue([]) },
        bloqueosTemporales: { findMany: jest.fn().mockResolvedValue([]) },
      },
    };
    poolDb = { execute: jest.fn() };
    eventEmitter = { emit: jest.fn() };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HorariosService,
        { provide: DRIZZLE_POOL_DB, useValue: poolDb },
        { provide: EventEmitter2, useValue: eventEmitter },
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
});
