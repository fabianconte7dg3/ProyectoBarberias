import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ClientesService } from './clientes.service';
import { CreateClienteDto } from './dto/create-cliente.dto';
import { UpdateClienteDto } from './dto/update-cliente.dto';
import { TenantContext } from '../database/tenant/tenant-context';
import { PgDialect } from 'drizzle-orm/pg-core';
import { type SQL } from 'drizzle-orm';
import {
  digitosCandidatosTelefono,
  normalizarTelefonoE164,
  normalizarTelefonoParaWhatsapp,
} from '../common/validators/telefono-whatsapp.validator';

describe('ClientesService', () => {
  let service: ClientesService;
  let txDb: {
    query: {
      clientes: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
      };
      citas: {
        findMany: jest.Mock;
      };
    };
    insert: jest.Mock;
    update: jest.Mock;
    transaction: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENTE_EXISTENTE = {
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: TENANT_ID,
    telefonoWhatsapp: '+50761234567',
    nombreCompleto: 'Cliente Existente',
    emailFacturacion: 'cliente@correo.test',
    notasPreferencia: 'Prefiere silencio',
    ausenciasStrikes: 1,
    totalGastado: '90.00',
    bloqueado: false,
  };

  beforeEach(async () => {
    txDb = {
      query: {
        clientes: {
          findFirst: jest.fn(),
          findMany: jest.fn(),
        },
        citas: {
          findMany: jest.fn(),
        },
      },
      insert: jest.fn(),
      update: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(txDb)),
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(txDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [ClientesService],
    }).compile();

    service = module.get<ClientesService>(ClientesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findOrCreatePublico', () => {
    it('si el teléfono ya existe, busca por dígitos equivalentes, no sobrescribe datos y devuelve solo { id }', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(CLIENTE_EXISTENTE);

      const result = await service.findOrCreatePublico({
        nombreCompleto: 'Intento Sobrescribir',
        telefonoWhatsapp: '6123-4567',
        notasPreferencia: 'Nota maliciosa',
      });

      expect(result).toEqual({ id: CLIENTE_EXISTENTE.id });
      expect(Object.keys(result)).toEqual(['id']);
      const callArg = txDb.query.clientes.findFirst.mock.calls[0][0];
      expect(callArg.columns).toEqual({ id: true });
      const rendered = new PgDialect().sqlToQuery(callArg.where as SQL);
      expect(rendered.sql).toContain('regexp_replace');
      expect(rendered.params).toEqual(
        expect.arrayContaining(['50761234567', '61234567']),
      );
      expect(txDb.query.clientes.findMany).not.toHaveBeenCalled();
      expect(txDb.insert).not.toHaveBeenCalled();
      expect(txDb.update).not.toHaveBeenCalled();
    });

    it('si el cliente es nuevo, lo crea en E.164 y devuelve únicamente { id } sin campos personales', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(undefined);
      const returning = jest.fn().mockResolvedValueOnce([CLIENTE_EXISTENTE]);
      const values = jest.fn().mockReturnValue({ returning });
      txDb.insert.mockReturnValueOnce({ values });

      const result = await service.findOrCreatePublico({
        nombreCompleto: 'Cliente Nuevo',
        telefonoWhatsapp: '6999-8888',
      });

      expect(result).toEqual({ id: CLIENTE_EXISTENTE.id });
      expect(Object.keys(result)).toEqual(['id']);
      expect(txDb.insert).toHaveBeenCalledTimes(1);
      expect(values).toHaveBeenCalledWith(
        expect.objectContaining({ telefonoWhatsapp: '+50769998888' }),
      );
    });

    it('si ocurre condición de carrera (23505) al insertar, resuelve por teléfono exacto y devuelve solo { id }', async () => {
      txDb.query.clientes.findFirst
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ id: CLIENTE_EXISTENTE.id });
      const returning = jest.fn().mockRejectedValueOnce({ code: '23505' });
      const values = jest.fn().mockReturnValue({ returning });
      txDb.insert.mockReturnValueOnce({ values });

      const result = await service.findOrCreatePublico({
        nombreCompleto: 'Concurrente',
        telefonoWhatsapp: '+50761234567',
      });

      expect(result).toEqual({ id: CLIENTE_EXISTENTE.id });
      expect(Object.keys(result)).toEqual(['id']);
      expect(txDb.query.clientes.findMany).not.toHaveBeenCalled();
    });

    it('si ocurre un error inesperado distinto de conflicto, lo relanza sin caer en findAll', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(undefined);
      const returning = jest
        .fn()
        .mockRejectedValueOnce(new Error('DB connection lost'));
      const values = jest.fn().mockReturnValue({ returning });
      txDb.insert.mockReturnValueOnce({ values });

      await expect(
        service.findOrCreatePublico({
          nombreCompleto: 'Fallo',
          telefonoWhatsapp: '+50760000001',
        }),
      ).rejects.toThrow('DB connection lost');

      expect(txDb.query.clientes.findMany).not.toHaveBeenCalled();
    });
  });

  describe('obtenerHistorialCitas', () => {
    it('proyecta columnas sin tokenCliente ni tokenExpiraEn y conserva el resto de la cita', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(CLIENTE_EXISTENTE);

      const citaDbRow = {
        id: '33333333-3333-4333-8333-333333333333',
        tenantId: TENANT_ID,
        clienteId: CLIENTE_EXISTENTE.id,
        empleadoId: '44444444-4444-4444-8444-444444444444',
        inicioEstimado: new Date('2026-07-26T15:00:00.000Z'),
        estado: 'completada',
        notas: 'Corte con tijera',
        tokenCliente: 'secret-client-token',
        tokenExpiraEn: new Date('2026-07-26T15:00:00.000Z'),
        empleado: { nombreCompleto: 'Barbero Uno' },
        servicio: { nombre: 'Corte' },
        combo: null,
        transaccion: { totalFacturado: '20.00', metodoPago: 'efectivo' },
      };
      txDb.query.citas.findMany.mockResolvedValueOnce([citaDbRow]);

      const result = await service.obtenerHistorialCitas(CLIENTE_EXISTENTE.id);

      const callArgs = txDb.query.citas.findMany.mock.calls[0][0];
      expect(callArgs.columns).toBeDefined();
      expect(callArgs.columns).not.toHaveProperty('tokenCliente');
      expect(callArgs.columns).not.toHaveProperty('tokenExpiraEn');
      expect(callArgs.columns.inicioEstimado).toBe(true);
      expect(callArgs.columns.notas).toBe(true);

      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty('tokenCliente');
      expect(result[0]).not.toHaveProperty('tokenExpiraEn');
      expect(result[0].inicioEstimado).toEqual(citaDbRow.inicioEstimado);
      expect(result[0].notas).toBe('Corte con tijera');
      expect(result[0].empleado).toEqual({ nombreCompleto: 'Barbero Uno' });
    });
  });

  describe('update', () => {
    it('rechaza con 404 si empleadoFrecuenteId pertenece a otro negocio o está inactivo', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(CLIENTE_EXISTENTE);
      (txDb as any).select = jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue([]),
        }),
      });

      await expect(
        service.update(CLIENTE_EXISTENTE.id, {
          empleadoFrecuenteId: '99999999-9999-4999-8999-999999999999',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(txDb.update).not.toHaveBeenCalled();
    });

    it('permite actualizar telefonoWhatsapp dentro de un savepoint en E.164 y lanza 409 claro si hay duplicado por dígitos o 23505', async () => {
      txDb.query.clientes.findFirst
        .mockResolvedValueOnce(CLIENTE_EXISTENTE) // findOne
        .mockResolvedValueOnce(undefined); // findIdByTelefonoExacto

      const returningOk = jest
        .fn()
        .mockResolvedValueOnce([
          { ...CLIENTE_EXISTENTE, telefonoWhatsapp: '+50769998888' },
        ]);
      const whereOk = jest.fn().mockReturnValue({ returning: returningOk });
      const setOk = jest.fn().mockReturnValue({ where: whereOk });
      txDb.update.mockReturnValueOnce({ set: setOk });

      const actualizado = await service.update(CLIENTE_EXISTENTE.id, {
        telefonoWhatsapp: ' 6999-8888 ',
      });

      expect(actualizado.telefonoWhatsapp).toBe('+50769998888');
      expect(txDb.transaction).toHaveBeenCalledTimes(1);
      expect(setOk).toHaveBeenCalledWith(
        expect.objectContaining({ telefonoWhatsapp: '+50769998888' }),
      );

      // Duplicado detectado por dígitos contra otro cliente -> 409 sin tocar update
      txDb.query.clientes.findFirst
        .mockResolvedValueOnce(CLIENTE_EXISTENTE)
        .mockResolvedValueOnce({ id: 'otro-cliente-id' });
      await expect(
        service.update(CLIENTE_EXISTENTE.id, {
          telefonoWhatsapp: '60009999',
        }),
      ).rejects.toThrow(ConflictException);

      // Condición de carrera (23505) -> también 409
      txDb.query.clientes.findFirst
        .mockResolvedValueOnce(CLIENTE_EXISTENTE)
        .mockResolvedValueOnce(undefined);
      const returningDup = jest.fn().mockRejectedValueOnce({ code: '23505' });
      const whereDup = jest.fn().mockReturnValue({ returning: returningDup });
      const setDup = jest.fn().mockReturnValue({ where: whereDup });
      txDb.update.mockReturnValueOnce({ set: setDup });

      await expect(
        service.update(CLIENTE_EXISTENTE.id, {
          telefonoWhatsapp: '+50760009999',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('validación y normalización unificada de teléfonos', () => {
    it('CreateClienteDto normaliza a E.164 local PA, +507, 507 sin + e internacionales con +, y rechaza inválidos', async () => {
      const casosValidos: Array<[string, string]> = [
        ['61234567', '+50761234567'],
        [' 6123-4567 ', '+50761234567'],
        ['6123 4567', '+50761234567'],
        ['+50761234567', '+50761234567'],
        ['50761234567', '+50761234567'],
        ['507 6123-4567', '+50761234567'],
        ['+13055550199', '+13055550199'],
      ];

      for (const [entrada, esperado] of casosValidos) {
        const dto = plainToInstance(CreateClienteDto, {
          nombreCompleto: 'Ana',
          telefonoWhatsapp: entrada,
        });
        expect(await validate(dto)).toHaveLength(0);
        expect(dto.telefonoWhatsapp).toBe(esperado);
        expect(normalizarTelefonoE164(entrada)).toBe(esperado);
      }

      for (const invalido of [
        '123',
        'abc',
        '',
        '   ',
        '00000000',
        '61234567abc',
        '13055550199',
      ]) {
        const dto = plainToInstance(CreateClienteDto, {
          nombreCompleto: 'Ana',
          telefonoWhatsapp: invalido,
        });
        const errores = await validate(dto);
        expect(errores.map((e) => e.property)).toContain('telefonoWhatsapp');
      }
    });

    it('UpdateClienteDto permite editar otros campos sin enviar telefonoWhatsapp (clientes antiguos) y normaliza a E.164 si se envía', async () => {
      const dtoSinTelefono = plainToInstance(UpdateClienteDto, {
        nombreCompleto: 'Nombre Nuevo',
      });
      expect(await validate(dtoSinTelefono)).toHaveLength(0);

      const dtoTelefonoInvalido = plainToInstance(UpdateClienteDto, {
        telefonoWhatsapp: '123',
      });
      const errores = await validate(dtoTelefonoInvalido);
      expect(errores.map((e) => e.property)).toContain('telefonoWhatsapp');

      const dtoTelefonoValido = plainToInstance(UpdateClienteDto, {
        telefonoWhatsapp: '6999-8888',
      });
      expect(await validate(dtoTelefonoValido)).toHaveLength(0);
      expect(dtoTelefonoValido.telefonoWhatsapp).toBe('+50769998888');
    });

    it('genera candidatos equivalentes entre 507XXXXXXXX y local, y normaliza datos antiguos para WhatsApp', () => {
      expect(digitosCandidatosTelefono('6123-4567')).toEqual(
        expect.arrayContaining(['50761234567', '61234567']),
      );
      expect(digitosCandidatosTelefono('+50761234567')).toEqual(
        expect.arrayContaining(['50761234567', '61234567']),
      );
      expect(normalizarTelefonoParaWhatsapp('6123-4567')).toBe('50761234567');
      expect(normalizarTelefonoParaWhatsapp('264-1234')).toBe('5072641234');
      expect(normalizarTelefonoParaWhatsapp('+13055550199')).toBe(
        '13055550199',
      );
    });

    it('findAll(q) busca también por dígitos limpios sin importar guiones ni prefijo', async () => {
      txDb.query.clientes.findMany.mockResolvedValueOnce([]);
      await service.findAll('6123-4567');

      const callArg = txDb.query.clientes.findMany.mock.calls[0][0];
      const rendered = new PgDialect().sqlToQuery(callArg.where as SQL);
      expect(rendered.sql).toContain('regexp_replace');
      expect(rendered.params).toContain('%61234567%');
    });

    it('findAll(q) usa translate(lower(...)) y normaliza el patrón para ignorar tildes, ñ y mayúsculas', async () => {
      txDb.query.clientes.findMany.mockResolvedValueOnce([]);
      await service.findAll('José Ñandú');

      const callArg = txDb.query.clientes.findMany.mock.calls[0][0];
      const rendered = new PgDialect().sqlToQuery(callArg.where as SQL);
      expect(rendered.sql).toContain('translate(lower(');
      expect(rendered.params).toContain('%jose nandu%');
    });
  });
});
