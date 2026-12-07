import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { NotasClinicasService } from './notas-clinicas.service';
import { TenantContext } from '../database/tenant/tenant-context';

describe('NotasClinicasService - aislamiento multi-tenant', () => {
  let service: NotasClinicasService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CITA_ID = '22222222-2222-4222-8222-222222222222';
  const PACIENTE_ID = '33333333-3333-4333-8333-333333333333';
  const USER = { userId: '44444444-4444-4444-8444-444444444444' };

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
      providers: [NotasClinicasService],
    }).compile();

    service = module.get<NotasClinicasService>(NotasClinicasService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('create rechaza con 404 si citaId pertenece a otro negocio', async () => {
    tenantDb.select.mockReturnValueOnce(makeSelectChain([]));

    await expect(
      service.create(
        {
          citaId: CITA_ID,
          pacienteId: PACIENTE_ID,
          diagnostico: 'Control',
        },
        USER,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('create rechaza con 404 si pacienteId pertenece a otro negocio', async () => {
    tenantDb.select
      .mockReturnValueOnce(makeSelectChain([{ id: CITA_ID }]))
      .mockReturnValueOnce(makeSelectChain([]));

    await expect(
      service.create(
        {
          citaId: CITA_ID,
          pacienteId: PACIENTE_ID,
          diagnostico: 'Control',
        },
        USER,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(tenantDb.insert).not.toHaveBeenCalled();
  });
});
