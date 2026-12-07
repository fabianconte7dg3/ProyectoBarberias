import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { ImportacionesService } from './importaciones.service';
import { ParserService } from './parser.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import {
  TenantContext,
  type TenantDb,
} from '../database/tenant/tenant-context';

describe('ImportacionesService', () => {
  let service: ImportacionesService;
  let parserService: { parseFile: jest.Mock };
  let queue: { add: jest.Mock };
  let txDb: {
    insert: jest.Mock;
    select: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const USUARIO_ID = '22222222-2222-4222-8222-222222222222';

  beforeEach(async () => {
    parserService = { parseFile: jest.fn() };
    queue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
    txDb = {
      insert: jest.fn(),
      select: jest.fn(),
    };

    jest
      .spyOn(TenantContext, 'getDb')
      .mockReturnValue(txDb as unknown as TenantDb);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImportacionesService,
        { provide: DRIZZLE_POOL_DB, useValue: {} },
        { provide: getQueueToken('importaciones'), useValue: queue },
        { provide: ParserService, useValue: parserService },
      ],
    }).compile();

    service = module.get<ImportacionesService>(ImportacionesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function readSheetRows(
    buffer: Buffer,
    expectedSheetName: string,
  ): Promise<unknown[][]> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
    );
    const sheet = workbook.getWorksheet(expectedSheetName);
    expect(sheet).toBeDefined();

    const rows: unknown[][] = [];
    sheet!.eachRow((row) => {
      rows.push(Array.isArray(row.values) ? row.values.slice(1) : []);
    });
    return rows;
  }

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('crearTrabajoImportacion', () => {
    it('parsea el archivo, crea el registro en trabajos_importacion y encola en BullMQ', async () => {
      const filas = [{ rowNumber: 2, data: { nombre: 'Ana' } }];
      parserService.parseFile.mockResolvedValueOnce(filas);

      const returning = jest
        .fn()
        .mockResolvedValueOnce([{ id: 'trab-1', estado: 'procesando' }]);
      const values = jest.fn().mockReturnValue({ returning });
      txDb.insert.mockReturnValueOnce({ values });

      const result = await service.crearTrabajoImportacion(
        Buffer.from('dummy'),
        'clientes.xlsx',
        'clientes',
        USUARIO_ID,
      );

      expect(parserService.parseFile).toHaveBeenCalledWith(
        expect.any(Buffer),
        'clientes.xlsx',
      );
      expect(values).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        iniciadoPorId: USUARIO_ID,
        tipo: 'clientes',
        nombreArchivo: 'clientes.xlsx',
        estado: 'procesando',
        totalFilas: 1,
      });
      expect(queue.add).toHaveBeenCalledWith('procesar-importacion', {
        trabajoId: 'trab-1',
        tenantId: TENANT_ID,
        tipo: 'clientes',
        filas,
      });
      expect(result).toEqual({
        trabajoId: 'trab-1',
        totalFilas: 1,
        estado: 'procesando',
        message: 'Procesamiento de importación encolado correctamente.',
      });
    });
  });

  describe('obtenerTrabajo', () => {
    it('retorna el trabajo cuando existe y lanza NotFoundException si no existe', async () => {
      const trabajo = { id: 'trab-1', estado: 'completado' };
      const where = jest
        .fn()
        .mockResolvedValueOnce([trabajo])
        .mockResolvedValueOnce([]);
      const from = jest.fn().mockReturnValue({ where });
      txDb.select.mockReturnValue({ from });

      await expect(service.obtenerTrabajo('trab-1')).resolves.toEqual(trabajo);
      await expect(service.obtenerTrabajo('inexistente')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('exportarFinanciero', () => {
    it('genera un .xlsx válido con cabeceras, filas numéricas y sanitización anti-fórmulas', async () => {
      const where = jest.fn().mockResolvedValueOnce([
        {
          id: 'tx-1',
          createdAt: new Date('2026-06-01T15:00:00.000Z'),
          metodoPago: 'efectivo',
          totalFacturado: '45.50',
          comisionEmpleado: '18.20',
          empleadoNombre: 'Carlos Barbero',
          clienteNombre: '=CMD("calc")',
        },
      ]);
      const leftJoin3 = jest.fn().mockReturnValue({ where });
      const leftJoin2 = jest.fn().mockReturnValue({ leftJoin: leftJoin3 });
      const leftJoin1 = jest.fn().mockReturnValue({ leftJoin: leftJoin2 });
      const from = jest.fn().mockReturnValue({ leftJoin: leftJoin1 });
      txDb.select.mockReturnValueOnce({ from });

      const buffer = await service.exportarFinanciero(
        '2026-06-01',
        '2026-06-02',
      );
      const rows = await readSheetRows(buffer, 'Reporte Financiero');

      expect(rows[0]).toEqual([
        'Fecha',
        'Cliente',
        'Empleado',
        'Método de Pago',
        'Total Facturado ($)',
        'Comisión ($)',
      ]);
      expect(rows[1]).toHaveLength(6);
      expect(rows[1][1]).toBe('\'=CMD("calc")');
      expect(rows[1][2]).toBe('Carlos Barbero');
      expect(rows[1][3]).toBe('efectivo');
      expect(rows[1][4]).toBe(45.5);
      expect(rows[1][5]).toBe(18.2);
    });

    it('rechaza rangos de fecha mayores a 1 año', async () => {
      await expect(
        service.exportarFinanciero('2024-01-01', '2026-01-01'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('exportarNomina', () => {
    it('genera un .xlsx válido agrupado por empleado con totales redondeados', async () => {
      const where = jest.fn().mockResolvedValueOnce([
        {
          empleadoId: 'emp-1',
          empleadoNombre: '+Admin',
          comisionAplicada: '10.125',
          subtotal: '25.00',
          fecha: new Date('2026-06-01T15:00:00.000Z'),
        },
        {
          empleadoId: 'emp-1',
          empleadoNombre: '+Admin',
          comisionAplicada: '5.10',
          subtotal: '15.00',
          fecha: new Date('2026-06-01T16:00:00.000Z'),
        },
      ]);
      const leftJoin3 = jest.fn().mockReturnValue({ where });
      const leftJoin2 = jest.fn().mockReturnValue({ leftJoin: leftJoin3 });
      const leftJoin1 = jest.fn().mockReturnValue({ leftJoin: leftJoin2 });
      const innerJoin = jest.fn().mockReturnValue({ leftJoin: leftJoin1 });
      const from = jest.fn().mockReturnValue({ innerJoin });
      txDb.select.mockReturnValueOnce({ from });

      const buffer = await service.exportarNomina('2026-06-01', '2026-06-02');
      const rows = await readSheetRows(buffer, 'Reporte de Nómina');

      expect(rows).toEqual([
        [
          'Empleado / Staff',
          'Total Ventas Generadas ($)',
          'Comisión Congelada a Pagar ($)',
        ],
        ["'+Admin", 40, 15.22],
      ]);
    });
  });

  describe('exportarClientesMarketing', () => {
    it('genera un .xlsx válido con clientes opt-in y sanitización', async () => {
      const where = jest.fn().mockResolvedValueOnce([
        {
          nombreCompleto: 'Sofía Méndez',
          telefonoWhatsapp: '+50761112222',
          emailFacturacion: 'sofia@test.com',
          notasPreferencia: '@nota',
        },
      ]);
      const from = jest.fn().mockReturnValue({ where });
      txDb.select.mockReturnValueOnce({ from });

      const buffer = await service.exportarClientesMarketing();
      const rows = await readSheetRows(buffer, 'Clientes Opt-In Marketing');

      expect(rows).toEqual([
        [
          'Nombre Completo',
          'Teléfono WhatsApp',
          'Email Facturación',
          'Notas de Preferencia',
          'Consentimiento Ley 81',
        ],
        [
          'Sofía Méndez',
          "'+50761112222",
          'sofia@test.com',
          "'@nota",
          'SÍ (Opt-In Autorizado)',
        ],
      ]);
    });
  });
});
