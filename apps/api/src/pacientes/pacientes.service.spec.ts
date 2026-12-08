import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  PacientesService,
  parsearNumeroExpedienteBusqueda,
} from './pacientes.service';
import { TenantContext } from '../database/tenant/tenant-context';

describe('PacientesService - aislamiento multi-tenant y carnet', () => {
  let service: PacientesService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
    query: {
      pacientes: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
      };
    };
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENTE_ID = '22222222-2222-4222-8222-222222222222';
  const PACIENTE_ID = '33333333-3333-4333-8333-333333333333';

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(rows),
    }),
  });

  const makeLimitSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue(rows),
      }),
    }),
  });

  const makeJoinLimitChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      innerJoin: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue(rows),
        }),
      }),
    }),
  });

  beforeEach(async () => {
    tenantDb = {
      select: jest.fn().mockReturnValue(makeSelectChain([])),
      insert: jest.fn(),
      update: jest.fn(),
      query: {
        pacientes: {
          findFirst: jest.fn(),
          findMany: jest.fn(),
        },
      },
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [PacientesService],
    }).compile();

    service = module.get<PacientesService>(PacientesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('create rechaza con 404 si clienteId pertenece a otro negocio', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([]));

    await expect(
      service.create({
        clienteId: CLIENTE_ID,
        nombre: 'Firulais',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('create inserta el paciente cuando clienteId pertenece al negocio actual', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([{ id: CLIENTE_ID }]));
    const creado = {
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Firulais',
    };
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([creado]),
      }),
    });

    const result = await service.create({
      clienteId: CLIENTE_ID,
      nombre: 'Firulais',
    });

    expect(result).toEqual(creado);
  });

  it('create, findAllByCliente, findOne y update nunca exponen carnetToken', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([{ id: CLIENTE_ID }]));
    tenantDb.insert.mockReturnValueOnce({
      values: jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([
          {
            id: PACIENTE_ID,
            tenantId: TENANT_ID,
            clienteId: CLIENTE_ID,
            nombre: 'Firulais',
            camposPersonalizados: {},
            carnetToken: 'secreto-no-exponer',
            activo: true,
            createdAt: new Date(),
          },
        ]),
      }),
    });

    const creado = await service.create({
      clienteId: CLIENTE_ID,
      nombre: 'Firulais',
    });
    expect((creado as Record<string, unknown>).carnetToken).toBeUndefined();

    tenantDb.query.pacientes.findMany.mockResolvedValueOnce([
      {
        id: PACIENTE_ID,
        tenantId: TENANT_ID,
        clienteId: CLIENTE_ID,
        nombre: 'Firulais',
        camposPersonalizados: {},
        carnetToken: 'secreto-no-exponer',
        activo: true,
        createdAt: new Date(),
      },
    ]);
    const lista = await service.findAllByCliente(CLIENTE_ID);
    expect((lista[0] as Record<string, unknown>).carnetToken).toBeUndefined();

    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Firulais',
      camposPersonalizados: {},
      carnetToken: 'secreto-no-exponer',
      activo: true,
      createdAt: new Date(),
    });
    const uno = await service.findOne(PACIENTE_ID);
    expect((uno as Record<string, unknown>).carnetToken).toBeUndefined();

    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Firulais',
      camposPersonalizados: {},
      carnetToken: 'secreto-no-exponer',
      activo: true,
      createdAt: new Date(),
    });
    tenantDb.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([
            {
              id: PACIENTE_ID,
              tenantId: TENANT_ID,
              clienteId: CLIENTE_ID,
              nombre: 'Firulais II',
              camposPersonalizados: {},
              carnetToken: 'secreto-no-exponer',
              activo: true,
              createdAt: new Date(),
            },
          ]),
        }),
      }),
    });
    const actualizado = await service.update(PACIENTE_ID, {
      nombre: 'Firulais II',
    });
    expect(
      (actualizado as Record<string, unknown>).carnetToken,
    ).toBeUndefined();
  });

  it('obtenerFicha exige veterinaria (403) y oculta peso_kg de camposPersonalizados', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'barberia' }]),
    );
    await expect(service.obtenerFicha(PACIENTE_ID)).rejects.toThrow(
      ForbiddenException,
    );

    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce(
        makeJoinLimitChain([
          {
            id: PACIENTE_ID,
            nombre: 'Max',
            numeroExpediente: 4,
            activo: true,
            camposPersonalizados: {
              especie: 'Perro',
              peso_kg: 15,
              alergias: 'Polen',
            },
            carnetToken: null,
            clienteId: CLIENTE_ID,
            clienteNombre: 'Lucía',
            clienteTelefono: '+50760001234',
          },
        ]),
      )
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              orderBy: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

    const ficha = await service.obtenerFicha(PACIENTE_ID);
    expect(ficha.paciente).toMatchObject({
      id: PACIENTE_ID,
      nombre: 'Max',
      numeroExpediente: 4,
      activo: true,
      tieneEnlaceCarnet: false,
      especie: 'Perro',
      alergias: 'Polen',
      raza: null,
    });
    expect((ficha.paciente as Record<string, unknown>).peso_kg).toBeUndefined();
  });

  it('actualizarFicha fusiona claves preservando existentes y borra con cadena vacía', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Max',
      camposPersonalizados: {
        especie: 'Perro',
        raza: 'Beagle',
        peso_kg: 12,
        extra_custom: 'conservar',
      },
      carnetToken: null,
      activo: true,
      createdAt: new Date(),
    });

    const setMock = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue([]),
    });
    tenantDb.update.mockReturnValueOnce({ set: setMock });

    // Segunda llamada interna a obtenerFicha
    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce(
        makeJoinLimitChain([
          {
            id: PACIENTE_ID,
            nombre: 'Max II',
            numeroExpediente: 4,
            activo: true,
            camposPersonalizados: {
              especie: 'Perro',
              peso_kg: 12,
              extra_custom: 'conservar',
              sexo: 'macho',
            },
            carnetToken: null,
            clienteId: CLIENTE_ID,
            clienteNombre: 'Lucía',
            clienteTelefono: '+50760001234',
          },
        ]),
      )
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              orderBy: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

    await service.actualizarFicha(PACIENTE_ID, {
      nombre: 'Max II',
      raza: '',
      sexo: 'macho',
    });

    expect(setMock).toHaveBeenCalledWith({
      nombre: 'Max II',
      camposPersonalizados: {
        especie: 'Perro',
        peso_kg: 12,
        extra_custom: 'conservar',
        sexo: 'macho',
      },
    });
  });

  it('actualizarFicha rechaza fecha_nacimiento inválida como 2026-02-31', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Max',
      camposPersonalizados: {},
      carnetToken: null,
      activo: true,
      createdAt: new Date(),
    });

    await expect(
      service.actualizarFicha(PACIENTE_ID, { fecha_nacimiento: '2026-02-31' }),
    ).rejects.toThrow(BadRequestException);
    expect(tenantDb.update).not.toHaveBeenCalled();
  });

  it('actualizarFicha rechaza nombre null con 400 y descarta arrays en camposPersonalizados', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Max',
      camposPersonalizados: {},
      carnetToken: null,
      activo: true,
      createdAt: new Date(),
    });

    await expect(
      service.actualizarFicha(PACIENTE_ID, {
        nombre: null as unknown as string,
      }),
    ).rejects.toThrow(BadRequestException);

    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      clienteId: CLIENTE_ID,
      nombre: 'Max',
      camposPersonalizados: ['basura'],
      carnetToken: null,
      activo: true,
      createdAt: new Date(),
    });
    const setMock = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue([]),
    });
    tenantDb.update.mockReturnValueOnce({ set: setMock });
    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce(
        makeJoinLimitChain([
          {
            id: PACIENTE_ID,
            nombre: 'Max',
            numeroExpediente: 4,
            activo: true,
            camposPersonalizados: { especie: 'Perro' },
            carnetToken: null,
            clienteId: CLIENTE_ID,
            clienteNombre: 'Lucía',
            clienteTelefono: '+50760001234',
          },
        ]),
      )
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              orderBy: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

    await service.actualizarFicha(PACIENTE_ID, { especie: 'Perro' });
    expect(setMock).toHaveBeenCalledWith({
      camposPersonalizados: { especie: 'Perro' },
    });
  });

  it('generarCarnetEnlace rechaza mascota inactiva con 400', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      activo: false,
      carnetToken: null,
    });

    await expect(
      service.generarCarnetEnlace(PACIENTE_ID, false),
    ).rejects.toThrow(BadRequestException);
    expect(tenantDb.update).not.toHaveBeenCalled();
  });

  it('generarCarnetEnlace reutiliza token existente salvo regenerar=true, y revocar lo borra', async () => {
    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      activo: true,
      carnetToken: 'token-existente-123456789012345678901234567890',
    });

    const reutilizado = await service.generarCarnetEnlace(PACIENTE_ID, false);
    expect(reutilizado.token).toBe(
      'token-existente-123456789012345678901234567890',
    );
    expect(tenantDb.update).not.toHaveBeenCalled();

    tenantDb.select.mockReturnValueOnce(
      makeLimitSelectChain([{ industria: 'veterinaria' }]),
    );
    tenantDb.query.pacientes.findFirst.mockResolvedValueOnce({
      id: PACIENTE_ID,
      tenantId: TENANT_ID,
      activo: true,
      carnetToken: 'token-existente-123456789012345678901234567890',
    });
    const setMock = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue([]),
    });
    tenantDb.update.mockReturnValueOnce({ set: setMock });

    const regenerado = await service.generarCarnetEnlace(PACIENTE_ID, true);
    expect(regenerado.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(regenerado.token).not.toBe(
      'token-existente-123456789012345678901234567890',
    );
  });

  it('buscarVeterinaria usa translate(lower(...)) y normaliza q para ignorar tildes, ñ y mayúsculas', async () => {
    const whereCountMock = jest.fn().mockResolvedValue([{ total: 0 }]);
    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          innerJoin: jest.fn().mockReturnValue({
            where: whereCountMock,
          }),
        }),
      });

    const resultado = await service.buscarVeterinaria({ q: 'Simón Peña' });

    expect(resultado).toEqual({ total: 0, items: [] });
    const whereSql = whereCountMock.mock.calls[0][0] as SQL;
    const rendered = new PgDialect().sqlToQuery(whereSql);
    expect(rendered.sql).toContain('translate(lower(');
    expect(rendered.sql).toContain("->>'microchip' ILIKE");
    expect(rendered.params).toContain('%simon pena%');
  });

  it('parsearNumeroExpedienteBusqueda reconoce EXP-0007, exp7 y 7, e ignora 0 o teléfonos largos', () => {
    expect(parsearNumeroExpedienteBusqueda('EXP-0007')).toBe(7);
    expect(parsearNumeroExpedienteBusqueda('exp7')).toBe(7);
    expect(parsearNumeroExpedienteBusqueda('  exp 0042  ')).toBe(42);
    expect(parsearNumeroExpedienteBusqueda('7')).toBe(7);
    expect(parsearNumeroExpedienteBusqueda('0')).toBeNull();
    expect(parsearNumeroExpedienteBusqueda('EXP-0000')).toBeNull();
    expect(parsearNumeroExpedienteBusqueda('50761110001')).toBeNull();
    expect(parsearNumeroExpedienteBusqueda('+50761110001')).toBeNull();
    expect(parsearNumeroExpedienteBusqueda('MC-007')).toBeNull();
  });

  it('buscarVeterinaria busca por expediente exacto y microchip escapando % y _ sin romper teléfonos largos', async () => {
    const whereExpMock = jest.fn().mockResolvedValue([{ total: 0 }]);
    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          innerJoin: jest.fn().mockReturnValue({
            where: whereExpMock,
          }),
        }),
      });

    await service.buscarVeterinaria({ q: 'EXP-0007' });
    const renderedExp = new PgDialect().sqlToQuery(
      whereExpMock.mock.calls[0][0] as SQL,
    );
    expect(renderedExp.sql).toContain('"pacientes"."numero_expediente" =');
    expect(renderedExp.params).toContain(7);

    const whereChipMock = jest.fn().mockResolvedValue([{ total: 0 }]);
    tenantDb.select
      .mockReturnValueOnce(makeLimitSelectChain([{ industria: 'veterinaria' }]))
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          innerJoin: jest.fn().mockReturnValue({
            where: whereChipMock,
          }),
        }),
      });

    await service.buscarVeterinaria({ q: '50761110001_ab%' });
    const renderedChip = new PgDialect().sqlToQuery(
      whereChipMock.mock.calls[0][0] as SQL,
    );
    expect(renderedChip.sql).not.toContain('"pacientes"."numero_expediente" =');
    expect(renderedChip.params).toContain('%50761110001\\_ab\\%%');
  });
});
