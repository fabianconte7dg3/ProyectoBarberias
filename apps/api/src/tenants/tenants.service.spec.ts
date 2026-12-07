import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { TenantsService } from './tenants.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';

describe('TenantsService', () => {
  let service: TenantsService;
  let db: { execute: jest.Mock; transaction: jest.Mock };
  let tx: { execute: jest.Mock; query: { barberias: { findFirst: jest.Mock } } };

  beforeEach(async () => {
    tx = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      query: { barberias: { findFirst: jest.fn() } },
    };
    db = {
      execute: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TenantsService,
        { provide: DRIZZLE_POOL_DB, useValue: db },
      ],
    }).compile();

    service = module.get<TenantsService>(TenantsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findPublicBySlug', () => {
    it('lanza NotFoundException si el slug no corresponde a un tenant activo', async () => {
      db.execute.mockResolvedValueOnce({ rows: [] });

      await expect(service.findPublicBySlug('inexistente')).rejects.toThrow(
        NotFoundException,
      );
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('expone telefonoNegocio dentro de runInTenantScope sin exponer campos sensibles', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      db.execute.mockResolvedValueOnce({ rows: [{ id: tenantId }] });
      const expected = {
        nombreComercial: 'Barbería Demo',
        slug: 'barberia-demo',
        telefonoNegocio: '+507 6123-4567',
        colorPrimario: null,
        logoUrl: null,
        industria: 'barberia',
        terminologiaEmpleado: 'Barbero',
        terminologiaServicio: 'Servicio',
        terminologiaCliente: 'Cliente',
        configCamposPersonalizados: [],
        configWidgetsDestacados: [],
        killSwitchActivo: false,
      };
      tx.query.barberias.findFirst.mockResolvedValueOnce(expected);

      const res = await service.findPublicBySlug('barberia-demo');

      expect(res).toEqual(expected);
      expect(tx.execute).toHaveBeenCalledTimes(2);
      const findArgs = tx.query.barberias.findFirst.mock.calls[0][0];
      expect(findArgs.columns.telefonoNegocio).toBe(true);
      expect(findArgs.columns.ruc).toBeUndefined();
    });
  });
});
