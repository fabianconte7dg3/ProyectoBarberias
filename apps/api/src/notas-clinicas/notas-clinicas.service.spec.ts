import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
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
  const USER = {
    userId: '44444444-4444-4444-8444-444444444444',
    rol: 'empleado' as const,
  };

  const makeSelectChain = (rows: unknown[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest
        .fn()
        .mockReturnValue(
          Object.assign(Promise.resolve(rows), { limit: () => rows }),
        ),
    }),
  });
  const industria = (valor: string) => makeSelectChain([{ industria: valor }]);
  const DTO = {
    citaId: CITA_ID,
    pacienteId: PACIENTE_ID,
    diagnostico: 'Control',
  };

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

  it('create rechaza con 404 si pacienteId pertenece a otro negocio', async () => {
    tenantDb.select
      .mockReturnValueOnce(industria('veterinaria'))
      .mockReturnValueOnce(makeSelectChain([]));

    await expect(service.create(DTO, USER)).rejects.toThrow(NotFoundException);
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('create rechaza con 404 si citaId pertenece a otro negocio', async () => {
    tenantDb.select
      .mockReturnValueOnce(industria('veterinaria'))
      .mockReturnValueOnce(makeSelectChain([{ id: PACIENTE_ID }]))
      .mockReturnValueOnce(makeSelectChain([]));

    await expect(service.create(DTO, USER)).rejects.toThrow(NotFoundException);
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('create rechaza una cita de otro paciente', async () => {
    tenantDb.select
      .mockReturnValueOnce(industria('veterinaria'))
      .mockReturnValueOnce(makeSelectChain([{ id: PACIENTE_ID }]))
      .mockReturnValueOnce(
        makeSelectChain([{ pacienteId: 'otro', notas: null }]),
      );

    await expect(service.create(DTO, USER)).rejects.toThrow(
      BadRequestException,
    );
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['veterinaria', { ...USER, rol: 'recepcion' as const }],
    ['veterinaria', { ...USER, imp: true }],
    ['clinica_medica', { ...USER, imp: true }],
  ])('%s: rechaza a quien no puede ver contenido', async (rubro, user) => {
    tenantDb.select.mockReturnValue(industria(rubro));

    await expect(service.create(DTO, user)).rejects.toThrow(ForbiddenException);
    await expect(service.findMisNotas(user)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.findByPaciente(PACIENTE_ID, user)).rejects.toThrow(
      ForbiddenException,
    );
    expect(tenantDb.insert).not.toHaveBeenCalled();
  });

  it('fuera de veterinaria exige cita y no hay historia compartida', async () => {
    tenantDb.select.mockReturnValue(industria('clinica_medica'));

    await expect(
      service.create({ pacienteId: PACIENTE_ID, motivo: 'Dolor' }, USER),
    ).rejects.toThrow(BadRequestException);
    await expect(service.findByPaciente(PACIENTE_ID, USER)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('create rechaza una consulta vacía', async () => {
    tenantDb.select.mockReturnValue(industria('veterinaria'));

    await expect(
      service.create({ pacienteId: PACIENTE_ID }, USER),
    ).rejects.toThrow(BadRequestException);
  });
});
