import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CajaService } from './caja.service';
import { CerrarCajaDto } from './dto/cerrar-caja.dto';
import { AuditService } from '../audit/audit.service';
import { TenantContext } from '../database/tenant/tenant-context';

describe('CajaService', () => {
  let service: CajaService;
  let auditService: { logAction: jest.Mock };
  let db: {
    query: { transacciones: { findMany: jest.Mock } };
    insert: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    auditService = { logAction: jest.fn().mockResolvedValue(undefined) };
    db = {
      query: { transacciones: { findMany: jest.fn() } },
      insert: jest.fn(),
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(db as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CajaService,
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<CajaService>(CajaService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getBalanceDelDia', () => {
    it('suma totalFacturado + propinaEmpleado en efectivo y solo montoEfectivoIngresado en mixto, devolviendo desglose exacto', async () => {
      db.query.transacciones.findMany.mockResolvedValue([
        {
          metodoPago: 'efectivo',
          totalFacturado: '20.10',
          propinaEmpleado: '3.20',
          montoEfectivoIngresado: null,
        },
        {
          metodoPago: 'efectivo',
          totalFacturado: '0.20',
          propinaEmpleado: '0.10',
          montoEfectivoIngresado: null,
        },
        {
          metodoPago: 'mixto',
          totalFacturado: '50.00',
          propinaEmpleado: '5.00',
          montoEfectivoIngresado: '15.00',
        },
        {
          metodoPago: 'mixto',
          totalFacturado: '30.00',
          propinaEmpleado: '0.00',
          montoEfectivoIngresado: null,
        },
      ]);

      const result = await service.getBalanceDelDia();

      // Ventas: 20.10 + 0.20 + 15.00 + 0 = 35.30 (exacto sin error binario)
      // Propinas efectivo: 3.20 + 0.10 = 3.30 (mixto no suma propina)
      // Total esperado: 35.30 + 3.30 = 38.60
      expect(result.ventasEfectivo).toBe(35.3);
      expect(result.propinasEfectivo).toBe(3.3);
      expect(result.efectivoEsperado).toBe(38.6);
      expect(result.cantidadTransaccionesEfectivo).toBe(4);
    });

    it('devuelve 0 en esperado, ventas y propinas cuando no hay transacciones del día', async () => {
      db.query.transacciones.findMany.mockResolvedValue([]);
      const result = await service.getBalanceDelDia();
      expect(result.efectivoEsperado).toBe(0);
      expect(result.ventasEfectivo).toBe(0);
      expect(result.propinasEfectivo).toBe(0);
    });

    it('usa el inicio del día de Panamá (UTC-5) aun pasada la medianoche UTC', async () => {
      jest.useFakeTimers();
      try {
        // 22:30 Panamá del 2026-12-07 == 2026-12-08T03:30:00Z
        jest.setSystemTime(new Date('2026-12-08T03:30:00.000Z'));
        db.query.transacciones.findMany.mockResolvedValue([]);

        const result = await service.getBalanceDelDia();
        expect(result.fecha.toISOString()).toBe('2026-12-07T05:00:00.000Z');
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('cerrarCaja', () => {
    beforeEach(() => {
      db.query.transacciones.findMany.mockResolvedValue([
        {
          metodoPago: 'efectivo',
          totalFacturado: '95.00',
          propinaEmpleado: '5.00',
          montoEfectivoIngresado: null,
        },
      ]);
      db.insert.mockReturnValue({
        values: jest.fn().mockReturnValue({
          returning: jest
            .fn()
            .mockResolvedValue([{ id: 'cierre-1', estado: 'cuadrado' }]),
        }),
      });
    });

    it('marca estado sobrante cuando lo declarado es mayor al esperado', async () => {
      await service.cerrarCaja(
        'user-1',
        { efectivoDeclarado: 110, notasAdmin: '' },
        '127.0.0.1',
        'jest',
      );

      const valuesCall = (db.insert.mock.results[0].value.values as jest.Mock)
        .mock.calls[0][0];
      expect(valuesCall.estado).toBe('sobrante');
    });

    it('marca estado faltante cuando lo declarado es menor al esperado', async () => {
      await service.cerrarCaja(
        'user-1',
        { efectivoDeclarado: 90, notasAdmin: '' },
        '127.0.0.1',
        'jest',
      );

      const valuesCall = (db.insert.mock.results[0].value.values as jest.Mock)
        .mock.calls[0][0];
      expect(valuesCall.estado).toBe('faltante');
    });

    it('marca estado cuadrado y registra auditoría cuando coincide exacto', async () => {
      await service.cerrarCaja(
        'user-1',
        { efectivoDeclarado: 100, notasAdmin: '' },
        '127.0.0.1',
        'jest',
      );

      const valuesCall = (db.insert.mock.results[0].value.values as jest.Mock)
        .mock.calls[0][0];
      expect(valuesCall.estado).toBe('cuadrado');
      expect(auditService.logAction).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          usuarioId: 'user-1',
          tablaAfectada: 'cierres_de_caja',
          accion: 'cierre_emergencia',
        }),
      );
    });

    it('rechaza efectivoDeclarado negativo en CerrarCajaDto y en cerrarCaja', async () => {
      const dtoNegativo = plainToInstance(CerrarCajaDto, {
        efectivoDeclarado: -5,
      });
      const errores = await validate(dtoNegativo);
      expect(errores.map((e) => e.property)).toContain('efectivoDeclarado');

      const dtoCero = plainToInstance(CerrarCajaDto, {
        efectivoDeclarado: 0,
      });
      expect(await validate(dtoCero)).toHaveLength(0);

      await expect(
        service.cerrarCaja(
          'user-1',
          { efectivoDeclarado: -10, notasAdmin: '' },
          '127.0.0.1',
          'jest',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
