import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { TenantsService } from './tenants.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';

describe('TenantsService', () => {
  let service: TenantsService;
  let db: { execute: jest.Mock; transaction: jest.Mock };
  let tx: {
    execute: jest.Mock;
    select: jest.Mock;
    query: { barberias: { findFirst: jest.Mock } };
  };

  // select().from().where().limit() -> filas
  const selectLogo = (rows: unknown[]) => ({
    from: () => ({ where: () => ({ limit: () => Promise.resolve(rows) }) }),
  });

  beforeEach(async () => {
    tx = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      select: jest.fn().mockReturnValue(selectLogo([])),
      query: { barberias: { findFirst: jest.fn() } },
    };
    db = {
      execute: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [TenantsService, { provide: DRIZZLE_POOL_DB, useValue: db }],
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

    it('con logo subido, logoUrl pasa a ser la ruta pública versionada y pisa el enlace externo', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      db.execute.mockResolvedValueOnce({ rows: [{ id: tenantId }] });
      tx.query.barberias.findFirst.mockResolvedValueOnce({
        nombreComercial: 'Demo',
        slug: 'barberia-demo',
        logoUrl: 'https://externo.example/logo.png',
      });
      tx.select.mockReturnValue(
        selectLogo([{ actualizadoAt: new Date(1700000000000) }]),
      );

      const res = await service.findPublicBySlug('barberia-demo');

      expect(res.logoUrl).toBe(
        '/tenants/publico/barberia-demo/logo?v=1700000000000',
      );
    });

    it('sin logo subido conserva el enlace externo', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      db.execute.mockResolvedValueOnce({ rows: [{ id: tenantId }] });
      tx.query.barberias.findFirst.mockResolvedValueOnce({
        slug: 'barberia-demo',
        logoUrl: 'https://externo.example/logo.png',
      });

      const res = await service.findPublicBySlug('barberia-demo');

      expect(res.logoUrl).toBe('https://externo.example/logo.png');
    });
  });

  describe('obtenerLogoPublico', () => {
    it('devuelve null sin consultar la base si el slug es inválido', async () => {
      await expect(service.obtenerLogoPublico('')).resolves.toBeNull();
      await expect(
        service.obtenerLogoPublico('a'.repeat(256)),
      ).resolves.toBeNull();
      expect(db.execute).not.toHaveBeenCalled();
    });

    it('devuelve null si el negocio no tiene logo o no está activo', async () => {
      db.execute.mockResolvedValueOnce({ rows: [] });
      await expect(service.obtenerLogoPublico('x')).resolves.toBeNull();
    });

    it('devuelve imagen, tipo y fecha vía la función SECURITY DEFINER', async () => {
      db.execute.mockResolvedValueOnce({
        rows: [
          {
            imagen: Buffer.from([1, 2, 3]),
            tipo: 'image/png',
            actualizado_at: new Date(1700000000000),
          },
        ],
      });
      const logo = await service.obtenerLogoPublico('demo');
      expect(logo?.tipo).toBe('image/png');
      expect(logo?.imagen).toEqual(Buffer.from([1, 2, 3]));
      expect(logo?.actualizadoAt.getTime()).toBe(1700000000000);
    });
  });
});
