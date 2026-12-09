import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthService } from './auth.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import { huellaCredencial, sesionRevocada } from './sesion';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn().mockResolvedValue('hashed'),
}));
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let db: { execute: jest.Mock; transaction: jest.Mock };
  let tx: { execute: jest.Mock; query: { usuarios: { findMany: jest.Mock } } };
  let jwtService: { sign: jest.Mock; verify: jest.Mock };
  const config = new ConfigService();

  beforeEach(async () => {
    tx = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      query: { usuarios: { findMany: jest.fn() } },
    };
    db = {
      execute: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };
    jwtService = {
      sign: jest.fn().mockReturnValue('signed-jwt'),
      verify: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DRIZZLE_POOL_DB, useValue: db },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    (bcrypt.compare as jest.Mock).mockReset();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('loginAdmin', () => {
    const dto = { email: 'admin@test.local', password: 'secret' };

    function mockAdminRow(overrides: Partial<Record<string, any>> = {}) {
      db.execute.mockResolvedValueOnce({
        rows: [
          {
            id: 'admin-1',
            tenant_id: '11111111-1111-4111-8111-111111111111',
            password: 'hashed-password',
            activo: true,
            rol: 'admin',
            nombre_completo: 'Dueño',
            ...overrides,
          },
        ],
      });
    }

    function mockTenantRow(overrides: Partial<Record<string, any>> = {}) {
      // runInTenantScope: 2 llamadas de setup (SET LOCAL ROLE, set_config) + 1 de la query real
      tx.execute
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({
          rows: [
            {
              slug: 'negocio-a',
              estado: 'activo',
              bloqueado_por_plataforma: false,
              ...overrides,
            },
          ],
        });
    }

    it('rechaza si no existe el admin', async () => {
      db.execute.mockResolvedValueOnce({ rows: [] });
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza si el usuario encontrado no tiene rol admin', async () => {
      mockAdminRow({ rol: 'empleado' });
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza si la cuenta no está activa', async () => {
      mockAdminRow({ activo: false });
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza si la contraseña no coincide', async () => {
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza si el tenant está bloqueado por la plataforma', async () => {
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantRow({ bloqueado_por_plataforma: true });
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rechaza si el tenant está suspendido por pago', async () => {
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantRow({ estado: 'suspendido_pago' });
      await expect(service.loginAdmin(dto as any)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('devuelve accessToken, tenantSlug y usuario cuando todo es válido', async () => {
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantRow({ slug: 'negocio-a' });

      const result = await service.loginAdmin(dto);

      expect(result.accessToken).toBe('signed-jwt');
      expect(result.tenantSlug).toBe('negocio-a');
      expect(result.usuario).toEqual({
        id: 'admin-1',
        nombreCompleto: 'Dueño',
        rol: 'admin',
      });
      expect(jwtService.sign).toHaveBeenCalledWith(
        {
          sub: 'admin-1',
          tenantId: '11111111-1111-4111-8111-111111111111',
          rol: 'admin',
          ini: expect.any(Number),
          sid: expect.any(String),
          cv: huellaCredencial(config, 'hashed-password'),
        },
        { expiresIn: 7200 },
      );
    });

    it('acepta slug coincidente y devuelve el tenantSlug confirmado por el servidor', async () => {
      db.execute.mockResolvedValueOnce({
        rows: [
          { id: '11111111-1111-4111-8111-111111111111', estado: 'activo' },
        ],
      });
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantRow({ slug: 'negocio-a' });

      const result = await service.loginAdmin({ ...dto, slug: 'negocio-a' });

      expect(result.accessToken).toBe('signed-jwt');
      expect(result.tenantSlug).toBe('negocio-a');
    });

    it('rechaza con el mismo mensaje de credenciales inválidas si la cuenta pertenece a OTRO negocio sin revelar existencia ni estado ajeno', async () => {
      // Slug de negocio B
      db.execute.mockResolvedValueOnce({
        rows: [
          { id: '22222222-2222-4222-8222-222222222222', estado: 'activo' },
        ],
      });
      // Admin inactivo perteneciente al negocio A
      mockAdminRow({
        tenant_id: '11111111-1111-4111-8111-111111111111',
        activo: false,
      });

      await expect(
        service.loginAdmin({ ...dto, slug: 'negocio-b' }),
      ).rejects.toThrow(new UnauthorizedException('Credenciales inválidas.'));

      // No compara password ni consulta el tenant A
      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('conserva el bloqueo progresivo por intentos en loginAdmin (incluyendo intentos cruzados de otro negocio)', async () => {
      for (let i = 0; i < 5; i++) {
        db.execute.mockResolvedValueOnce({
          rows: [
            { id: '22222222-2222-4222-8222-222222222222', estado: 'activo' },
          ],
        });
        mockAdminRow({ tenant_id: '11111111-1111-4111-8111-111111111111' });
        await expect(
          service.loginAdmin({ ...dto, slug: 'negocio-b' }),
        ).rejects.toThrow(UnauthorizedException);
      }

      db.execute.mockClear();
      await expect(
        service.loginAdmin({ ...dto, slug: 'negocio-b' }),
      ).rejects.toThrow(ForbiddenException);
      expect(db.execute).not.toHaveBeenCalled();
    });

    it('limpia los intentos fallidos de loginAdmin tras un login exitoso', async () => {
      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      await expect(service.loginAdmin(dto)).rejects.toThrow(
        UnauthorizedException,
      );

      mockAdminRow();
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantRow({ slug: 'negocio-a' });
      const result = await service.loginAdmin(dto);
      expect(result.accessToken).toBe('signed-jwt');
    });
  });

  describe('loginStaff', () => {
    const dto = { slug: 'qa-test', userId: 'staff-1', pin: '0000' };

    function mockTenantAndStaff(
      staffOverrides: Partial<Record<string, any>> = {},
    ) {
      db.execute.mockResolvedValueOnce({
        rows: [
          { id: '11111111-1111-4111-8111-111111111111', estado: 'activo' },
        ],
      });
      tx.execute.mockResolvedValue({ rows: [] });
      tx.query.usuarios.findMany.mockResolvedValueOnce([
        {
          id: 'staff-1',
          tenantId: '11111111-1111-4111-8111-111111111111',
          rol: 'empleado',
          pinAcceso: 'hashed-pin',
          activo: true,
          nombreCompleto: 'Empleado QA',
          ...staffOverrides,
        },
      ]);
    }

    it('rechaza y bloquea progresivamente tras 5 intentos fallidos, sin tocar la DB en el 6to', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      for (let i = 0; i < 5; i++) {
        mockTenantAndStaff();
        await expect(service.loginStaff(dto as any)).rejects.toThrow(
          UnauthorizedException,
        );
      }

      db.execute.mockClear();
      await expect(service.loginStaff(dto as any)).rejects.toThrow(
        ForbiddenException,
      );
      expect(db.execute).not.toHaveBeenCalled();
    });

    it('limpia los intentos fallidos tras un login exitoso', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      mockTenantAndStaff();
      await expect(service.loginStaff(dto as any)).rejects.toThrow(
        UnauthorizedException,
      );

      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantAndStaff();
      const result = await service.loginStaff(dto);

      expect(result.accessToken).toBe('signed-jwt');
      expect(result.usuario).toEqual({
        id: 'staff-1',
        nombreCompleto: 'Empleado QA',
        rol: 'empleado',
      });
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'staff-1',
          rol: 'empleado',
          ini: expect.any(Number),
          sid: expect.any(String),
          cv: huellaCredencial(config, 'hashed-pin'),
        }),
        { expiresIn: 7200 },
      );
    });

    it('rechaza si la cuenta de staff está suspendida', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantAndStaff({ activo: false });
      await expect(service.loginStaff(dto as any)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rechaza un negocio bloqueado por la plataforma solo tras validar el PIN', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      mockTenantAndStaff();
      tx.execute.mockResolvedValue({
        rows: [{ bloqueado_por_plataforma: true }],
      });
      await expect(service.loginStaff(dto)).rejects.toThrow(
        new UnauthorizedException('Usuario o PIN inválido.'),
      );

      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantAndStaff();
      tx.execute.mockResolvedValue({
        rows: [{ bloqueado_por_plataforma: true }],
      });
      await expect(service.loginStaff(dto)).rejects.toThrow(
        /bloqueada preventivamente por la plataforma/,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('solicita columnas explícitas en loginStaff sin password ni tokens', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      mockTenantAndStaff();
      await service.loginStaff(dto);

      const callArg = tx.query.usuarios.findMany.mock.calls[0][0];
      expect(callArg.columns).toEqual(
        expect.objectContaining({
          id: true,
          tenantId: true,
          nombreCompleto: true,
          rol: true,
          pinAcceso: true,
          activo: true,
        }),
      );
      expect(callArg.columns).not.toHaveProperty('password');
      expect(callArg.columns).not.toHaveProperty('tokenActivacion');
      expect(callArg.columns).not.toHaveProperty('webauthnCredentialId');
    });
  });

  describe('getStaffForLogin', () => {
    it('incluye roles empleado, recepcion y admin para alimentar agenda y reserva pública', async () => {
      db.execute.mockResolvedValueOnce({
        rows: [
          { id: '11111111-1111-4111-8111-111111111111', estado: 'activo' },
        ],
      });
      tx.execute.mockResolvedValue({ rows: [] });
      tx.query.usuarios.findMany.mockResolvedValueOnce([
        { id: 'admin-1', nombreCompleto: 'Dueño QA', rol: 'admin' },
        { id: 'staff-1', nombreCompleto: 'Empleado QA', rol: 'empleado' },
      ]);

      const result = await service.getStaffForLogin('qa-test');
      expect(result).toHaveLength(2);

      const callArg = tx.query.usuarios.findMany.mock.calls[0][0];
      const compiled = new PgDialect().sqlToQuery(callArg.where);
      expect(compiled.params).toContain('empleado');
      expect(compiled.params).toContain('recepcion');
      expect(compiled.params).toContain('admin');
      expect(callArg.columns).toEqual(
        expect.objectContaining({
          id: true,
          nombreCompleto: true,
          rol: true,
          recibeReservas: true,
        }),
      );
      expect(compiled.sql).not.toContain('recibe_reservas');
    });

    it('expone recibeReservas sin filtrar a quienes tienen recibeReservas=false para conservar login por PIN', async () => {
      db.execute.mockResolvedValueOnce({
        rows: [
          { id: '11111111-1111-4111-8111-111111111111', estado: 'activo' },
        ],
      });
      tx.execute.mockResolvedValue({ rows: [] });
      tx.query.usuarios.findMany.mockResolvedValueOnce([
        {
          id: 'emp-off',
          nombreCompleto: 'Barbero Apagado',
          rol: 'empleado',
          recibeReservas: false,
        },
        {
          id: 'emp-on',
          nombreCompleto: 'Barbero Activo',
          rol: 'empleado',
          recibeReservas: true,
        },
      ]);

      const result = await service.getStaffForLogin('qa-test');
      expect(result).toEqual([
        {
          id: 'emp-off',
          nombreCompleto: 'Barbero Apagado',
          rol: 'empleado',
          recibeReservas: false,
        },
        {
          id: 'emp-on',
          nombreCompleto: 'Barbero Activo',
          rol: 'empleado',
          recibeReservas: true,
        },
      ]);
    });
  });

  describe('getMe', () => {
    function makeSelectChain(rowsQueue: Array<Array<Record<string, unknown>>>) {
      return jest.fn().mockImplementation(() => ({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            limit: jest
              .fn()
              .mockImplementation(() =>
                Promise.resolve(rowsQueue.shift() ?? []),
              ),
          }),
        }),
      }));
    }

    it('devuelve tenantSlug y nombreCompleto leyendo desde TenantContext.getDb() (RLS)', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const rlsTx = {
        select: makeSelectChain([
          [{ slug: 'qa-test' }],
          [{ nombreCompleto: 'Carlos QA' }],
        ]),
      } as any;

      const result = await TenantContext.run({ tenantId, db: rlsTx }, () =>
        service.getMe({
          userId: 'u1',
          tenantId,
          rol: 'empleado',
        }),
      );

      expect(result).toEqual({
        userId: 'u1',
        tenantId,
        tenantSlug: 'qa-test',
        rol: 'empleado',
        nombreCompleto: 'Carlos QA',
      });
      expect(rlsTx.select).toHaveBeenCalledTimes(2);
    });

    it('preserva los claims de impersonación junto con tenantSlug', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const rlsTx = {
        select: makeSelectChain([
          [{ slug: 'veterinaria-piloto' }],
          [{ nombreCompleto: 'Dra. Ana' }],
        ]),
      } as any;

      const result = await TenantContext.run({ tenantId, db: rlsTx }, () =>
        service.getMe({
          userId: 'u2',
          tenantId,
          rol: 'admin',
          imp: true,
          impBy: 'sa-1',
          impByEmail: 'soporte@volumetrixpa.com',
        }),
      );

      expect(result).toEqual({
        userId: 'u2',
        tenantId,
        tenantSlug: 'veterinaria-piloto',
        rol: 'admin',
        nombreCompleto: 'Dra. Ana',
        imp: true,
        impBy: 'sa-1',
        impByEmail: 'soporte@volumetrixpa.com',
      });
    });

    it('funciona para superadmin sin tenantId sin exigir TenantContext', async () => {
      const superAdmin = { userId: 'sa-1', rol: 'superadmin' as const };
      await expect(service.getMe(superAdmin)).resolves.toEqual(superAdmin);
    });

    it('rechaza con UnauthorizedException si la barbería de la sesión no existe bajo RLS', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const rlsTx = {
        select: makeSelectChain([[]]),
      } as any;

      await expect(
        TenantContext.run({ tenantId, db: rlsTx }, () =>
          service.getMe({ userId: 'u1', tenantId, rol: 'admin' }),
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('renovarSesion', () => {
    const tenantId = '11111111-1111-4111-8111-111111111111';
    const ahora = new Date('2026-12-08T12:00:00Z');
    const ahoraSeg = ahora.getTime() / 1000;

    beforeEach(() => jest.useFakeTimers().setSystemTime(ahora));
    afterEach(() => jest.useRealTimers());

    function renovar(
      { ini = ahoraSeg - 3600, imp = false, sinSesion = false } = {},
      negocio: Record<string, unknown> = {},
    ) {
      const rlsTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    estado: 'activo',
                    bloqueadoPorPlataforma: false,
                    ...negocio,
                  },
                ]),
            }),
          }),
        }),
      } as any;
      return TenantContext.run({ tenantId, db: rlsTx }, () =>
        service.renovarSesion({
          userId: 'u1',
          tenantId,
          rol: 'empleado',
          ...(sinSesion ? {} : { sesion: { ini, sid: 's1', cv: 'c1' } }),
          ...(imp ? { imp: true } : {}),
        }),
      );
    }

    it('reemite con los mismos ini/sid/cv por 2 h y cookie hasta el tope', async () => {
      const result = await renovar();

      expect(jwtService.sign).toHaveBeenCalledWith(
        {
          sub: 'u1',
          tenantId,
          rol: 'empleado',
          ini: ahoraSeg - 3600,
          sid: 's1',
          cv: 'c1',
        },
        { expiresIn: 7200 },
      );
      expect(result).toEqual({
        accessToken: 'signed-jwt',
        maxAgeMs: 11 * 3600 * 1000,
      });
    });

    it('recorta la vigencia al tope de 12 h desde el login', async () => {
      const result = await renovar({ ini: ahoraSeg - 12 * 3600 + 600 });

      expect(jwtService.sign).toHaveBeenCalledWith(expect.anything(), {
        expiresIn: 600,
      });
      expect(result.maxAgeMs).toBe(600 * 1000);
    });

    it('rechaza cumplidas las 12 h', async () => {
      await expect(renovar({ ini: ahoraSeg - 12 * 3600 })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it.each([
      ['impersonación', { imp: true }, {}],
      ['token sin datos de sesión', { sinSesion: true }, {}],
      ['negocio bloqueado', {}, { bloqueadoPorPlataforma: true }],
      ['negocio no activo', {}, { estado: 'suspendido_pago' }],
    ])('no renueva: %s', async (_caso, sesion, negocio) => {
      await expect(renovar(sesion, negocio)).rejects.toThrow(
        ForbiddenException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });
  });

  describe('cerrarSesion', () => {
    it('revoca el sid de un token válido', () => {
      jwtService.verify.mockReturnValueOnce({ sid: 'sid-cerrado' });
      service.cerrarSesion('token');
      expect(sesionRevocada('sid-cerrado')).toBe(true);
    });

    it('ignora cookie ausente o token inválido', () => {
      jwtService.verify.mockImplementationOnce(() => {
        throw new Error('jwt expired');
      });
      expect(() => service.cerrarSesion('vencido')).not.toThrow();
      expect(() => service.cerrarSesion(undefined)).not.toThrow();
      expect(jwtService.verify).toHaveBeenCalledTimes(1);
    });
  });
});
