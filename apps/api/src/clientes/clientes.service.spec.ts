import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ClientesService } from './clientes.service';
import { TenantContext } from '../database/tenant/tenant-context';
import { eq } from 'drizzle-orm';
import * as schema from '../database/schema';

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
    it('si el teléfono ya existe, busca por coincidencia exacta, no sobrescribe datos y devuelve solo { id }', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(CLIENTE_EXISTENTE);

      const result = await service.findOrCreatePublico({
        nombreCompleto: 'Intento Sobrescribir',
        telefonoWhatsapp: '+50761234567',
        notasPreferencia: 'Nota maliciosa',
      });

      expect(result).toEqual({ id: CLIENTE_EXISTENTE.id });
      expect(Object.keys(result)).toEqual(['id']);
      expect(txDb.query.clientes.findFirst).toHaveBeenCalledWith({
        where: eq(schema.clientes.telefonoWhatsapp, '+50761234567'),
        columns: { id: true },
      });
      expect(txDb.query.clientes.findMany).not.toHaveBeenCalled();
      expect(txDb.insert).not.toHaveBeenCalled();
      expect(txDb.update).not.toHaveBeenCalled();
    });

    it('si el cliente es nuevo, lo crea y devuelve únicamente { id } sin campos personales', async () => {
      txDb.query.clientes.findFirst.mockResolvedValueOnce(undefined);
      const returning = jest.fn().mockResolvedValueOnce([CLIENTE_EXISTENTE]);
      const values = jest.fn().mockReturnValue({ returning });
      txDb.insert.mockReturnValueOnce({ values });

      const result = await service.findOrCreatePublico({
        nombreCompleto: 'Cliente Nuevo',
        telefonoWhatsapp: '+50769998888',
      });

      expect(result).toEqual({ id: CLIENTE_EXISTENTE.id });
      expect(Object.keys(result)).toEqual(['id']);
      expect(txDb.insert).toHaveBeenCalledTimes(1);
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
  });
});
