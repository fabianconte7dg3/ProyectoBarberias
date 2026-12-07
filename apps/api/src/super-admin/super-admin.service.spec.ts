import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { SuperAdminService } from './super-admin.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { AuditService } from '../audit/audit.service';

describe('SuperAdminService - obtenerMetricasNegocio', () => {
  let service: SuperAdminService;
  const mockDb = {
    execute: jest.fn(),
  };

  beforeEach(async () => {
    mockDb.execute.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SuperAdminService,
        { provide: DRIZZLE_POOL_DB, useValue: mockDb },
        { provide: JwtService, useValue: { sign: jest.fn() } },
        { provide: AuditService, useValue: { logAction: jest.fn() } },
      ],
    }).compile();

    service = module.get<SuperAdminService>(SuperAdminService);
  });

  it('devuelve distribucionPlanes con todos los planes reales desde get_platform_business_metrics()', async () => {
    mockDb.execute.mockResolvedValueOnce({
      rows: [
        {
          barberias_nuevas_mes: '5',
          barberias_nuevas_semana: '2',
          canceladas_mes: '0',
          plan_basico_count: '1',
          plan_premium_count: '0',
          distribucion_planes: [
            {
              planId: 'independiente',
              nombre: 'Plan Individual (1 Empleado)',
              cantidad: 2,
            },
            {
              planId: 'basico',
              nombre: 'Plan Starter (1 a 3 Empleados)',
              cantidad: 1,
            },
            {
              planId: 'pro',
              nombre: 'Plan Pro (4 a 8 Empleados)',
              cantidad: 3,
            },
            {
              planId: 'premium',
              nombre: 'Plan Elite (9+ Empleados)',
              cantidad: 0,
            },
          ],
          barberias_en_riesgo: [],
        },
      ],
    });

    const result = await service.obtenerMetricasNegocio();

    expect(result).toEqual({
      nuevasMes: 5,
      nuevasSemana: 2,
      canceladasMes: 0,
      barberiasBasico: 1,
      barberiasPremium: 0,
      distribucionPlanes: [
        {
          planId: 'independiente',
          nombre: 'Plan Individual (1 Empleado)',
          cantidad: 2,
        },
        {
          planId: 'basico',
          nombre: 'Plan Starter (1 a 3 Empleados)',
          cantidad: 1,
        },
        { planId: 'pro', nombre: 'Plan Pro (4 a 8 Empleados)', cantidad: 3 },
        { planId: 'premium', nombre: 'Plan Elite (9+ Empleados)', cantidad: 0 },
      ],
      barberiasEnRiesgo: [],
    });
  });

  it('mantiene fallback a basico/premium si distribucion_planes no viene en el row', async () => {
    mockDb.execute.mockResolvedValueOnce({
      rows: [
        {
          barberias_nuevas_mes: 1,
          barberias_nuevas_semana: 1,
          canceladas_mes: 0,
          plan_basico_count: 2,
          plan_premium_count: 1,
          barberias_en_riesgo: [],
        },
      ],
    });

    const result = await service.obtenerMetricasNegocio();

    expect(result?.distribucionPlanes).toEqual([
      { planId: 'basico', nombre: 'Básico', cantidad: 2 },
      { planId: 'premium', nombre: 'Premium', cantidad: 1 },
    ]);
  });
});
