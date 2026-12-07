import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CombosService } from './combos.service';
import { UpdateComboDto } from './dto/update-combo.dto';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';

describe('CombosService - aislamiento multi-tenant', () => {
  let service: CombosService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    transaction: jest.Mock;
    query: { combos: { findFirst: jest.Mock } };
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const COMBO_ID = '22222222-2222-4222-8222-222222222222';
  const SERVICIO_1 = '33333333-3333-4333-8333-333333333333';
  const SERVICIO_2 = '55555555-5555-4555-8555-555555555555';
  const SERVICIO_OTRO = '44444444-4444-4444-8444-444444444444';

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(rows),
    }),
  });

  beforeEach(async () => {
    tenantDb = {
      select: jest.fn().mockReturnValue(makeSelectChain([])),
      insert: jest.fn(),
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue(undefined),
        }),
      }),
      delete: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tenantDb)),
      query: {
        combos: { findFirst: jest.fn() },
      },
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [CombosService, { provide: DRIZZLE_POOL_DB, useValue: {} }],
    }).compile();

    service = module.get<CombosService>(CombosService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('create rechaza con 404 si algún servicioId pertenece a otro negocio', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([{ id: SERVICIO_1 }]));

    await expect(
      service.create({
        nombre: 'Combo Inválido',
        precioTotal: 30,
        servicios: [
          { servicioId: SERVICIO_1, precioAsignado: 15 },
          { servicioId: SERVICIO_OTRO, precioAsignado: 15 },
        ],
      }),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('create rechaza con 400 si se repite el mismo servicioId en el combo', async () => {
    await expect(
      service.create({
        nombre: 'Combo Repetido',
        precioTotal: 30,
        servicios: [
          { servicioId: SERVICIO_1, precioAsignado: 15 },
          { servicioId: SERVICIO_1, precioAsignado: 15 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('update rechaza con 404 si algún servicioId nuevo pertenece a otro negocio', async () => {
    tenantDb.query.combos.findFirst.mockResolvedValueOnce({
      id: COMBO_ID,
      servicios: [],
    });
    tenantDb.select.mockReturnValueOnce(makeSelectChain([{ id: SERVICIO_1 }]));

    await expect(
      service.update(COMBO_ID, {
        servicios: [
          { servicioId: SERVICIO_1, precioAsignado: 15 },
          { servicioId: SERVICIO_OTRO, precioAsignado: 15 },
        ],
      }),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.delete).not.toHaveBeenCalled();
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('update permite editar nombre, precio, limpiar duracionAjustadaMinutos (null) y reemplazar servicios', async () => {
    const comboActualizado = {
      id: COMBO_ID,
      nombre: 'Combo Editado',
      precioTotal: '28.00',
      duracionAjustadaMinutos: null,
      servicios: [],
    };
    tenantDb.query.combos.findFirst
      .mockResolvedValueOnce({ id: COMBO_ID, servicios: [] })
      .mockResolvedValueOnce(comboActualizado);
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: SERVICIO_1 }, { id: SERVICIO_2 }]),
    );
    const deleteWhereMock = jest.fn().mockResolvedValue(undefined);
    tenantDb.delete.mockReturnValueOnce({ where: deleteWhereMock });
    const insertValuesMock = jest.fn().mockResolvedValue(undefined);
    tenantDb.insert.mockReturnValueOnce({ values: insertValuesMock });

    const setMock = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(undefined),
    });
    tenantDb.update.mockReturnValueOnce({ set: setMock });

    const res = await service.update(COMBO_ID, {
      nombre: 'Combo Editado',
      precioTotal: 28,
      duracionAjustadaMinutos: null,
      servicios: [
        { servicioId: SERVICIO_1, orden: 0, precioAsignado: 18 },
        { servicioId: SERVICIO_2, orden: 1, precioAsignado: 10 },
      ],
    });

    expect(res).toEqual(comboActualizado);
    expect(setMock).toHaveBeenCalledWith({
      nombre: 'Combo Editado',
      precioTotal: '28',
      duracionAjustadaMinutos: null,
    });
    expect(tenantDb.delete).toHaveBeenCalled();
    expect(insertValuesMock).toHaveBeenCalledWith([
      {
        tenantId: TENANT_ID,
        comboId: COMBO_ID,
        servicioId: SERVICIO_1,
        orden: 0,
        precioAsignado: '18',
      },
      {
        tenantId: TENANT_ID,
        comboId: COMBO_ID,
        servicioId: SERVICIO_2,
        orden: 1,
        precioAsignado: '10',
      },
    ]);
  });

  it('update parcial solo con servicios no ejecuta update vacío sobre combos', async () => {
    tenantDb.query.combos.findFirst
      .mockResolvedValueOnce({ id: COMBO_ID, servicios: [] })
      .mockResolvedValueOnce({ id: COMBO_ID, servicios: [] });
    tenantDb.select.mockReturnValueOnce(
      makeSelectChain([{ id: SERVICIO_1 }, { id: SERVICIO_2 }]),
    );
    tenantDb.delete.mockReturnValueOnce({
      where: jest.fn().mockResolvedValue(undefined),
    });
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockResolvedValue(undefined),
    });

    await service.update(COMBO_ID, {
      servicios: [
        { servicioId: SERVICIO_1, precioAsignado: 15 },
        { servicioId: SERVICIO_2, precioAsignado: 15 },
      ],
    });

    expect(tenantDb.update).not.toHaveBeenCalled();
  });

  it('UpdateComboDto valida nombre no vacío, mínimo 2 servicios y permite duracionAjustadaMinutos null', async () => {
    const dtoValido = plainToInstance(UpdateComboDto, {
      nombre: '  Nuevo Combo  ',
      precioTotal: 20,
      duracionAjustadaMinutos: null,
      servicios: [
        { servicioId: SERVICIO_1, precioAsignado: 10 },
        { servicioId: SERVICIO_2, precioAsignado: 10 },
      ],
    });
    expect(dtoValido.nombre).toBe('Nuevo Combo');
    expect(await validate(dtoValido)).toHaveLength(0);

    const dtoNombreVacio = plainToInstance(UpdateComboDto, { nombre: '   ' });
    const nombreErrors = await validate(dtoNombreVacio);
    expect(nombreErrors.some((e) => e.property === 'nombre')).toBe(true);

    const dtoUnServicio = plainToInstance(UpdateComboDto, {
      servicios: [{ servicioId: SERVICIO_1, precioAsignado: 10 }],
    });
    const serviciosErrors = await validate(dtoUnServicio);
    expect(serviciosErrors.some((e) => e.property === 'servicios')).toBe(true);

    const dtoDuracionCero = plainToInstance(UpdateComboDto, {
      duracionAjustadaMinutos: 0,
    });
    const durErrors = await validate(dtoDuracionCero);
    expect(
      durErrors.some((e) => e.property === 'duracionAjustadaMinutos'),
    ).toBe(true);
  });
});
