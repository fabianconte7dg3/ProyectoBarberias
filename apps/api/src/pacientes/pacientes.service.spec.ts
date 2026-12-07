import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PacientesService } from './pacientes.service';
import { TenantContext } from '../database/tenant/tenant-context';

describe('PacientesService - aislamiento multi-tenant', () => {
  let service: PacientesService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENTE_ID = '22222222-2222-4222-8222-222222222222';

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(rows),
    }),
  });

  beforeEach(async () => {
    tenantDb = {
      select: jest.fn().mockReturnValue(makeSelectChain([])),
      insert: jest.fn(),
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
      id: '33333333-3333-4333-8333-333333333333',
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
});
