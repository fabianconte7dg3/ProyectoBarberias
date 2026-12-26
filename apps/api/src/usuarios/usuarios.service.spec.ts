import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UsuariosService } from './usuarios.service';
import { UsuariosController } from './usuarios.controller';
import { UpdateDisponibilidadDto } from './dto/update-disponibilidad.dto';
import { UpdateIdentidadDto } from './dto/update-identidad.dto';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { AuditService } from '../audit/audit.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { TenantContext } from '../database/tenant/tenant-context';
import { crearJpeg } from '../../test/helpers/jpeg-fixture';
import { crearPng } from '../../test/helpers/png-fixture';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-pin'),
}));
import * as bcrypt from 'bcrypt';

// Simula el patrón fluido de Drizzle `select().from().where().limit()`, donde tanto
// `.where(...)` como `.limit(...)` deben poder awaitearse directo (algunas queries del
// servicio no llaman `.limit()`).
function selectChainable(result: any) {
  const whereResult: any = Promise.resolve(result);
  whereResult.limit = jest.fn().mockReturnValue(Promise.resolve(result));
  return {
    from: jest
      .fn()
      .mockReturnValue({ where: jest.fn().mockReturnValue(whereResult) }),
  };
}

describe('UsuariosService', () => {
  let service: UsuariosService;
  let auditService: { logAction: jest.Mock };
  let injectedDb: any;
  let txDb: any;
  let getDbSpy: jest.SpyInstance;

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    auditService = { logAction: jest.fn().mockResolvedValue(undefined) };
    injectedDb = {
      select: jest.fn(),
      execute: jest.fn(),
      transaction: jest.fn(),
    };
    txDb = {
      select: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
      query: { usuarios: { findMany: jest.fn(), findFirst: jest.fn() } },
    };

    getDbSpy = jest.spyOn(TenantContext, 'getDb').mockReturnValue(txDb);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsuariosService,
        { provide: DRIZZLE_POOL_DB, useValue: injectedDb },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<UsuariosService>(UsuariosService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('inviteStaff', () => {
    it('rechaza cuando ya se alcanzó el límite de empleados del plan', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([{ planId: 'basico' }]));
      injectedDb.select.mockReturnValueOnce(
        selectChainable([{ limiteEmpleados: 2 }]),
      );
      txDb.select.mockReturnValueOnce(selectChainable([{ count: 2 }]));

      await expect(
        service.inviteStaff(
          { nombreCompleto: 'X', rol: 'empleado' } as any,
          TENANT_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('crea la invitación cuando hay cupo disponible', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([{ planId: 'basico' }]));
      injectedDb.select.mockReturnValueOnce(
        selectChainable([{ limiteEmpleados: 3 }]),
      );
      txDb.select.mockReturnValueOnce(selectChainable([{ count: 1 }]));
      txDb.insert.mockReturnValue({
        values: jest.fn().mockReturnValue({
          returning: jest
            .fn()
            .mockResolvedValue([{ id: 'user-1', token: 'activation-token' }]),
        }),
      });

      const result = await service.inviteStaff(
        { nombreCompleto: 'X', rol: 'empleado' } as any,
        TENANT_ID,
      );

      expect(result.activationToken).toBe('activation-token');
    });
  });

  describe('toggleKillSwitch', () => {
    it('no hace nada y no audita si ya está en el estado pedido', async () => {
      txDb.select.mockReturnValueOnce(
        selectChainable([{ killSwitchActivo: true }]),
      );

      const result = await service.toggleKillSwitch(TENANT_ID, 'admin-1', true);

      expect(result.message).toMatch(/ya se encuentra/);
      expect(auditService.logAction).not.toHaveBeenCalled();
    });

    it('actualiza el estado y registra auditoría cuando cambia', async () => {
      txDb.select.mockReturnValueOnce(
        selectChainable([{ killSwitchActivo: false }]),
      );
      txDb.update.mockReturnValue({
        set: jest
          .fn()
          .mockReturnValue({ where: jest.fn().mockResolvedValue(undefined) }),
      });

      const result = await service.toggleKillSwitch(
        TENANT_ID,
        'admin-1',
        true,
        '127.0.0.1',
        'jest',
      );

      expect(result.killSwitchActivo).toBe(true);
      expect(auditService.logAction).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'kill_switch',
          payloadDespues: { killSwitchActivo: true },
        }),
      );
    });

    it('lanza NotFoundException si el negocio no existe', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([]));
      await expect(
        service.toggleKillSwitch(TENANT_ID, 'admin-1', true),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('identidad del negocio (dirección)', () => {
    const actualizar = async (cambios: { direccion?: string }) => {
      txDb.select.mockReturnValueOnce(
        selectChainable([{ nombreComercial: 'Vet', direccion: null }]),
      );
      const set = jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([{ nombreComercial: 'Vet' }]),
        }),
      });
      txDb.update.mockReturnValue({ set });
      await service.actualizarIdentidad(TENANT_ID, 'admin-1', cambios);
      return set.mock.calls[0][0];
    };

    it('obtenerIdentidad devuelve la dirección', async () => {
      txDb.select
        .mockReturnValueOnce(
          selectChainable([
            { nombreComercial: 'Vet', direccion: 'Calle 5', slug: 'vet' },
          ]),
        )
        .mockReturnValueOnce(selectChainable([]));
      const identidad = await service.obtenerIdentidad(TENANT_ID);
      expect(identidad).toMatchObject({ direccion: 'Calle 5' });
      expect(identidad).not.toHaveProperty('slug');
      expect(txDb.select.mock.calls[0][0]).toHaveProperty('direccion');
    });

    it('obtenerIdentidad incluye la ruta del logo subido, versionada, sin tocar logoUrl', async () => {
      txDb.select
        .mockReturnValueOnce(
          selectChainable([
            {
              nombreComercial: 'Vet',
              logoUrl: 'https://externo.example/l.png',
              slug: 'vet',
            },
          ]),
        )
        .mockReturnValueOnce(
          selectChainable([{ actualizadoAt: new Date(1700000000000) }]),
        );
      await expect(service.obtenerIdentidad(TENANT_ID)).resolves.toMatchObject({
        logoUrl: 'https://externo.example/l.png',
        logoArchivoUrl: '/tenants/publico/vet/logo?v=1700000000000',
      });
    });

    it('guarda la dirección recortada', async () => {
      await expect(
        actualizar({ direccion: '  Calle 5, local 2 ' }),
      ).resolves.toMatchObject({ direccion: 'Calle 5, local 2' });
    });

    it('una dirección vacía la borra (null)', async () => {
      await expect(actualizar({ direccion: '   ' })).resolves.toMatchObject({
        direccion: null,
      });
    });

    it('sin dirección en el cuerpo no la toca', async () => {
      const set = await actualizar({});
      expect(set).not.toHaveProperty('direccion');
    });

    it('el DTO rechaza más de 200 caracteres', async () => {
      const ok = plainToInstance(UpdateIdentidadDto, {
        direccion: 'a'.repeat(200),
      });
      const largo = plainToInstance(UpdateIdentidadDto, {
        direccion: 'a'.repeat(201),
      });
      await expect(validate(ok)).resolves.toHaveLength(0);
      await expect(validate(largo)).resolves.toHaveLength(1);
    });
  });

  describe('updateComision', () => {
    it('lanza NotFoundException si el usuario no existe', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([]));
      await expect(service.updateComision('user-x', 15)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('actualiza la comisión y registra auditoría', async () => {
      txDb.select.mockReturnValueOnce(
        selectChainable([
          { porcentajeComision: '10', porcentajeComisionProducto: '5' },
        ]),
      );
      txDb.update.mockReturnValue({
        set: jest
          .fn()
          .mockReturnValue({ where: jest.fn().mockResolvedValue(undefined) }),
      });

      const result = await service.updateComision(
        'user-x',
        20,
        8,
        'admin-1',
        '127.0.0.1',
        'jest',
      );

      expect(result).toEqual({
        success: true,
        porcentajeComision: 20,
        porcentajeComisionProducto: 8,
      });
      expect(auditService.logAction).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'cambio_comision' }),
      );
    });
  });

  describe('updateDisponibilidad', () => {
    it('DTO valida que recibeReservas sea booleano estricto y el endpoint exige rol admin', async () => {
      expect(
        await validate(
          plainToInstance(UpdateDisponibilidadDto, { recibeReservas: false }),
        ),
      ).toHaveLength(0);
      expect(
        await validate(
          plainToInstance(UpdateDisponibilidadDto, { recibeReservas: true }),
        ),
      ).toHaveLength(0);
      expect(
        await validate(
          plainToInstance(UpdateDisponibilidadDto, { recibeReservas: 'false' }),
        ),
      ).not.toHaveLength(0);
      expect(
        await validate(plainToInstance(UpdateDisponibilidadDto, {})),
      ).not.toHaveLength(0);

      const method = Object.getOwnPropertyDescriptor(
        UsuariosController.prototype,
        'updateDisponibilidad',
      )?.value as object;
      expect(Reflect.getMetadata(ROLES_KEY, method)).toEqual(['admin']);
    });

    it('lanza NotFoundException si el usuario no existe en el tenant', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([]));
      await expect(
        service.updateDisponibilidad('user-x', false, 'admin-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('rechaza cambiar recibeReservas en rol recepcion', async () => {
      txDb.select.mockReturnValueOnce(
        selectChainable([
          { id: 'recep-1', rol: 'recepcion', recibeReservas: true },
        ]),
      );

      await expect(
        service.updateDisponibilidad('recep-1', false, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      expect(txDb.update).not.toHaveBeenCalled();
      expect(auditService.logAction).not.toHaveBeenCalled();
    });

    it('actualiza recibeReservas para empleado y admin y registra auditoría', async () => {
      for (const rol of ['empleado', 'admin'] as const) {
        txDb.select.mockReturnValueOnce(
          selectChainable([{ id: `u-${rol}`, rol, recibeReservas: true }]),
        );
        const setMock = jest
          .fn()
          .mockReturnValue({ where: jest.fn().mockResolvedValue(undefined) });
        txDb.update.mockReturnValueOnce({ set: setMock });

        const result = await service.updateDisponibilidad(
          `u-${rol}`,
          false,
          'admin-1',
          '127.0.0.1',
          'jest',
        );

        expect(result).toEqual({
          success: true,
          id: `u-${rol}`,
          recibeReservas: false,
        });
        expect(setMock).toHaveBeenCalledWith({ recibeReservas: false });
        expect(auditService.logAction).toHaveBeenCalledWith(
          expect.objectContaining({
            usuarioId: 'admin-1',
            tablaAfectada: 'usuarios',
            registroId: `u-${rol}`,
            accion: 'cambio_disponibilidad',
            payloadAntes: { recibeReservas: true },
            payloadDespues: { recibeReservas: false },
          }),
        );
      }
    });
  });

  describe('activateStaff', () => {
    it('lanza NotFoundException si el token no existe', async () => {
      injectedDb.execute.mockResolvedValue({ rows: [] });
      await expect(
        service.activateStaff({ token: 'bad-token', pin: '1234' } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('lanza BadRequestException si el token expiró', async () => {
      injectedDb.execute.mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            tenantId: TENANT_ID,
            tokenExpiraEn: new Date(Date.now() - 1000),
          },
        ],
      });
      await expect(
        service.activateStaff({ token: 'expired', pin: '1234' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('activa la cuenta con PIN hasheado cuando el token es válido', async () => {
      injectedDb.execute.mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            tenantId: TENANT_ID,
            tokenExpiraEn: new Date(Date.now() + 1000 * 60),
          },
        ],
      });
      const returning = jest.fn().mockResolvedValue([{ id: 'user-1' }]);
      const tx = {
        execute: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockReturnValue({
          set: () => ({ where: () => ({ returning }) }),
        }),
      };
      injectedDb.transaction.mockImplementation((cb: any) => cb(tx));

      const result = await service.activateStaff({
        token: 'valid',
        pin: '1234',
      });

      expect(bcrypt.hash).toHaveBeenCalledWith('1234', 10);
      expect(tx.update).toHaveBeenCalled();
      expect(result.message).toMatch(/activada exitosamente/);

      // Sin filas actualizadas (token ya usado o que no es del personal).
      returning.mockResolvedValue([]);
      await expect(
        service.activateStaff({ token: 'valid', pin: '1234' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('verificarTokenActivacion', () => {
    it('devuelve { valido: false } si el token no existe', async () => {
      injectedDb.execute.mockResolvedValue({ rows: [] });

      const result = await service.verificarTokenActivacion('inexistente');

      expect(result).toEqual({ valido: false });
      expect(getDbSpy).not.toHaveBeenCalled();
    });

    it('devuelve { valido: false } si token_expira_en ya pasó', async () => {
      injectedDb.execute.mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            tenant_id: TENANT_ID,
            email: 'owner@test.local',
            token_activacion: 'expired-token',
            token_expira_en: new Date(Date.now() - 60_000),
            activo: false,
          },
        ],
      });

      const result = await service.verificarTokenActivacion('expired-token');

      expect(result).toEqual({ valido: false });
      expect(Object.keys(result)).toEqual(['valido']);
    });

    it('devuelve { valido: true } sin exponer datos del usuario cuando el token es válido', async () => {
      injectedDb.execute.mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            tenant_id: TENANT_ID,
            email: 'owner@test.local',
            token_activacion: 'valid-token',
            token_expira_en: new Date(Date.now() + 60 * 60 * 1000),
            activo: false,
          },
        ],
      });

      const result = await service.verificarTokenActivacion('valid-token');

      expect(result).toEqual({ valido: true });
      expect(Object.keys(result)).toEqual(['valido']);
      expect(getDbSpy).not.toHaveBeenCalled();
    });

    it('devuelve { valido: true } si token_expira_en es null', async () => {
      injectedDb.execute.mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            tenant_id: TENANT_ID,
            token_expira_en: null,
          },
        ],
      });

      const result = await service.verificarTokenActivacion('valid-token');

      expect(result).toEqual({ valido: true });
    });
  });

  describe('findAll y findOne (exclusión de credenciales)', () => {
    const FULL_DB_ROW = {
      id: 'user-1',
      tenantId: TENANT_ID,
      nombreCompleto: 'Barbero Uno',
      email: 'barbero@test.local',
      password: '$2b$10$hashedpassword',
      rol: 'empleado',
      porcentajeComision: '50.00',
      porcentajeComisionProducto: '10.00',
      pinAcceso: '$2b$10$hashedpin',
      tokenActivacion: 'secret-activation-token',
      tokenExpiraEn: new Date('2026-12-31T00:00:00Z'),
      webauthnCredentialId: 'cred-id-secret',
      activo: true,
      recibeReservas: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };

    function projectColumns<T extends Record<string, any>>(
      row: T,
      columns?: Record<string, boolean>,
    ) {
      if (!columns) return { ...row };
      return Object.fromEntries(
        Object.entries(row).filter(([key]) => columns[key] === true),
      );
    }

    it('findAll solicita selección explícita de columnas, omite credenciales y calcula tieneHorarioEfectivo con 2 consultas de horario', async () => {
      txDb.query.usuarios.findMany.mockImplementation((opts?: any) =>
        Promise.resolve([projectColumns(FULL_DB_ROW, opts?.columns)]),
      );
      txDb.select
        .mockReturnValueOnce(selectChainable([]))
        .mockReturnValueOnce(selectChainable([{ activo: true }]));

      const result = await service.findAll();

      expect(txDb.query.usuarios.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: expect.objectContaining({
            id: true,
            nombreCompleto: true,
            rol: true,
            activo: true,
            recibeReservas: true,
          }),
        }),
      );
      expect(txDb.select).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(1);
      expect(result[0].recibeReservas).toBe(true);
      expect(result[0].tieneHorarioEfectivo).toBe(true);
      expect(result[0]).not.toHaveProperty('password');
      expect(result[0]).not.toHaveProperty('pinAcceso');
      expect(result[0]).not.toHaveProperty('tokenActivacion');
      expect(result[0]).not.toHaveProperty('tokenExpiraEn');
      expect(result[0]).not.toHaveProperty('webauthnCredentialId');
      expect(result[0].nombreCompleto).toBe('Barbero Uno');
    });

    it('findAll respeta la precedencia de horario-efectivo.util en tieneHorarioEfectivo (propio inactivo vence al local activo)', async () => {
      const usuariosRows = [
        { ...FULL_DB_ROW, id: 'u-propio-activo' },
        { ...FULL_DB_ROW, id: 'u-propio-inactivo' },
        { ...FULL_DB_ROW, id: 'u-hereda-local' },
      ];
      txDb.query.usuarios.findMany.mockImplementation((opts?: any) =>
        Promise.resolve(
          usuariosRows.map((row) => projectColumns(row, opts?.columns)),
        ),
      );
      txDb.select
        .mockReturnValueOnce(
          selectChainable([
            { empleadoId: 'u-propio-activo', activo: true },
            { empleadoId: 'u-propio-inactivo', activo: false },
          ]),
        )
        .mockReturnValueOnce(selectChainable([{ activo: true }]));

      const result = await service.findAll();

      expect(result).toEqual([
        expect.objectContaining({
          id: 'u-propio-activo',
          tieneHorarioEfectivo: true,
        }),
        expect.objectContaining({
          id: 'u-propio-inactivo',
          tieneHorarioEfectivo: false,
        }),
        expect.objectContaining({
          id: 'u-hereda-local',
          tieneHorarioEfectivo: true,
        }),
      ]);

      // Sin filas propias y sin local activo -> false
      txDb.query.usuarios.findMany.mockResolvedValueOnce([
        {
          id: 'u-sin-horario',
          nombreCompleto: 'Sin Horario',
          rol: 'empleado',
          activo: true,
        },
      ]);
      txDb.select
        .mockReturnValueOnce(selectChainable([]))
        .mockReturnValueOnce(selectChainable([{ activo: false }]));

      const sinHorarioRes = await service.findAll();
      expect(sinHorarioRes[0].tieneHorarioEfectivo).toBe(false);
    });

    it('findOne solicita selección explícita de columnas y omite credenciales', async () => {
      txDb.query.usuarios.findFirst.mockImplementation((opts?: any) =>
        Promise.resolve(projectColumns(FULL_DB_ROW, opts?.columns)),
      );

      const result = await service.findOne('user-1');

      expect(txDb.query.usuarios.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: expect.objectContaining({
            id: true,
            nombreCompleto: true,
            rol: true,
            activo: true,
          }),
        }),
      );
      expect(result).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('pinAcceso');
      expect(result).not.toHaveProperty('tokenActivacion');
      expect(result).not.toHaveProperty('tokenExpiraEn');
      expect(result).not.toHaveProperty('webauthnCredentialId');
    });

    it('findOne lanza NotFoundException si el usuario no existe', async () => {
      txDb.query.usuarios.findFirst.mockResolvedValue(undefined);
      await expect(service.findOne('no-existe')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('logo del negocio (archivo)', () => {
    const valuesMock = jest.fn();
    const onConflict = jest.fn();

    beforeEach(() => {
      valuesMock
        .mockReset()
        .mockReturnValue({ onConflictDoUpdate: onConflict });
      onConflict.mockReset().mockResolvedValue(undefined);
      txDb.insert.mockReturnValue({ values: valuesMock });
    });

    it('guarda un PNG saneado, audita y devuelve la ruta versionada', async () => {
      txDb.select.mockReturnValueOnce(
        selectChainable([{ slug: 'mi-negocio' }]),
      );
      const res = await service.guardarLogo(
        TENANT_ID,
        'admin-1',
        crearPng({ bloquesExtra: true }),
        '1.2.3.4',
        'ua',
      );
      const guardado = valuesMock.mock.calls[0][0] as {
        tenantId: string;
        tipo: string;
        subidoPor: string;
        imagen: Buffer;
      };
      expect(guardado.tenantId).toBe(TENANT_ID);
      expect(guardado.tipo).toBe('image/png');
      expect(guardado.subidoPor).toBe('admin-1');
      expect(guardado.imagen.includes(Buffer.from('tEXt'))).toBe(false);
      expect(res.logoArchivoUrl).toMatch(
        /^\/tenants\/publico\/mi-negocio\/logo\?v=\d+$/,
      );
      expect(auditService.logAction).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'actualizar_identidad',
          payloadDespues: expect.objectContaining({ logoArchivo: 'subido' }),
        }),
      );
    });

    it('acepta JPEG', async () => {
      txDb.select.mockReturnValueOnce(selectChainable([{ slug: 'x' }]));
      await service.guardarLogo(TENANT_ID, 'a', crearJpeg());
      expect(valuesMock.mock.calls[0][0].tipo).toBe('image/jpeg');
    });

    it('400 sin archivo, con SVG o con bytes que no son imagen; no escribe', async () => {
      await expect(
        service.guardarLogo(TENANT_ID, 'a', undefined),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.guardarLogo(
          TENANT_ID,
          'a',
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(txDb.insert).not.toHaveBeenCalled();
      expect(auditService.logAction).not.toHaveBeenCalled();
    });

    it('quitarLogo borra y audita solo si había logo', async () => {
      const returning = jest
        .fn()
        .mockResolvedValueOnce([{ tenantId: TENANT_ID }])
        .mockResolvedValueOnce([]);
      txDb.delete = jest
        .fn()
        .mockReturnValue({ where: jest.fn().mockReturnValue({ returning }) });

      await expect(service.quitarLogo(TENANT_ID, 'a')).resolves.toEqual({
        logoArchivoUrl: null,
      });
      expect(auditService.logAction).toHaveBeenCalledTimes(1);
      await service.quitarLogo(TENANT_ID, 'a');
      expect(auditService.logAction).toHaveBeenCalledTimes(1);
    });

    it('subir y quitar el logo son solo para admin', () => {
      for (const metodo of ['subirLogo', 'quitarLogo'] as const) {
        const fn = Object.getOwnPropertyDescriptor(
          UsuariosController.prototype,
          metodo,
        )?.value as object;
        expect(Reflect.getMetadata(ROLES_KEY, fn)).toEqual(['admin']);
      }
    });
  });
});
