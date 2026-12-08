import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { AuditService } from '../../src/audit/audit.service';
import { CajaService } from '../../src/caja/caja.service';
import { ClientesService } from '../../src/clientes/clientes.service';
import { DatosService } from '../../src/datos/datos.service';
import { HorariosService } from '../../src/horarios/horarios.service';
import { TransaccionesService } from '../../src/transacciones/transacciones.service';
import {
  appDb,
  closeTestDb,
  crearCitaFixture,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearServicioFixture,
  crearTenantFixture,
  runInTenantScope,
} from './setup/test-db';

describe('Correcciones Fase 23 (integración Postgres + RLS)', () => {
  const eventEmitterStub = { emit: jest.fn() };
  const auditService = new AuditService(appDb);
  const cajaService = new CajaService(auditService);
  const clientesService = new ClientesService();
  const datosService = new DatosService();
  const yappyStub = {
    initiatePayment: jest
      .fn()
      .mockResolvedValue({ modo: 'comercial', orderId: 'yp-int-1' }),
  };
  const dgiStub = {
    emitirFacturaAsync: jest.fn().mockResolvedValue(undefined),
  };
  const productosStub = { descontarStockAtomico: jest.fn() };
  const transaccionesService = new TransaccionesService(
    yappyStub as any,
    dgiStub as any,
    productosStub as any,
  );
  const horariosService = new HorariosService(
    appDb,
    eventEmitterStub as any,
    auditService,
  );

  let tenantA: typeof schema.barberias.$inferSelect;
  let tenantB: typeof schema.barberias.$inferSelect;
  let adminA: typeof schema.usuarios.$inferSelect;
  let empA: typeof schema.usuarios.$inferSelect;
  let empB: typeof schema.usuarios.$inferSelect;

  beforeAll(async () => {
    tenantA = await crearTenantFixture({
      nombreComercial: 'Barberia Fase 23 A',
    });
    tenantB = await crearTenantFixture({
      nombreComercial: 'Barberia Fase 23 B',
    });

    adminA = await crearEmpleadoFixture(tenantA.id, {
      rol: 'admin',
      nombreCompleto: 'Admin A',
      email: `admin-a-${crypto.randomUUID()}@test.local`,
    });
    empA = await crearEmpleadoFixture(tenantA.id, {
      rol: 'empleado',
      nombreCompleto: 'Empleado A',
    });
    empB = await crearEmpleadoFixture(tenantB.id, {
      rol: 'empleado',
      nombreCompleto: 'Empleado B',
    });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('CajaService.getBalanceDelDia suma totalFacturado + propinaEmpleado en efectivo en centavos exactos y deja mixto igual', async () => {
    await runInTenantScope(appDb, tenantA.id, async (tx) => {
      await tx.insert(schema.transacciones).values([
        {
          tenantId: tenantA.id,
          idempotencyKey: `caja-ef-1-${crypto.randomUUID()}`,
          metodoPago: 'efectivo',
          totalFacturado: '15.10',
          montoEfectivoIngresado: '20.00',
          comisionEmpleado: '7.55',
          propinaEmpleado: '2.20',
        },
        {
          tenantId: tenantA.id,
          idempotencyKey: `caja-ef-2-${crypto.randomUUID()}`,
          metodoPago: 'efectivo',
          totalFacturado: '0.20',
          montoEfectivoIngresado: '1.00',
          comisionEmpleado: '0.10',
          propinaEmpleado: '0.10',
        },
        {
          tenantId: tenantA.id,
          idempotencyKey: `caja-mix-${crypto.randomUUID()}`,
          metodoPago: 'mixto',
          totalFacturado: '40.00',
          montoEfectivoIngresado: '10.00',
          comisionEmpleado: '20.00',
          propinaEmpleado: '4.00',
        },
      ]);

      const balance = await cajaService.getBalanceDelDia();
      expect(balance.ventasEfectivo).toBe(25.3); // 15.10 + 0.20 + 10.00
      expect(balance.propinasEfectivo).toBe(2.3); // 2.20 + 0.10 (mixto excluido)
      expect(balance.efectivoEsperado).toBe(27.6);
      expect(balance.cantidadTransaccionesEfectivo).toBe(3);
    });
  });

  it('ClientesService.update permite cambiar telefonoWhatsapp, lanza 409 en duplicado sin abortar la tx y permite editar otros campos en teléfonos antiguos inválidos', async () => {
    const cli1 = await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '+50761110001',
      nombreCompleto: 'Cliente Uno',
    });
    await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '+50761110002',
      nombreCompleto: 'Cliente Dos',
    });
    const cliLegacy = await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '1234',
      nombreCompleto: 'Cliente Antiguo',
    });

    await runInTenantScope(appDb, tenantA.id, async () => {
      // Editar otros campos de cliente antiguo con teléfono inválido funciona sin error
      const legacyEditado = await clientesService.update(cliLegacy.id, {
        nombreCompleto: 'Cliente Antiguo Editado',
      });
      expect(legacyEditado.nombreCompleto).toBe('Cliente Antiguo Editado');
      expect(legacyEditado.telefonoWhatsapp).toBe('1234');

      // Duplicado contra cli2 debe lanzar 409 Conflict SIN abortar la transacción externa
      await expect(
        clientesService.update(cli1.id, {
          telefonoWhatsapp: '+50761110002',
        }),
      ).rejects.toThrow(ConflictException);

      // Si la tx externa no quedó abortada (25P02), otra consulta dentro del mismo scope funciona
      const verificacion = await clientesService.findOne(cli1.id);
      expect(verificacion.telefonoWhatsapp).toBe('+50761110001');

      // Cambio a teléfono libre en el negocio funciona
      const actualizado = await clientesService.update(cli1.id, {
        telefonoWhatsapp: '+50761110099',
      });
      expect(actualizado.telefonoWhatsapp).toBe('+50761110099');
    });
  });

  it('ClientesService y DatosService detectan duplicados y bloqueos por dígitos en clientes antiguos sin migrar, guardan nuevos/editados en E.164 y buscan por dígitos', async () => {
    const cliLegacyGuion = await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '6555-1234',
      nombreCompleto: 'Legacy Guion',
    });
    const cliLegacyBloqueado = await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '6666-7777',
      nombreCompleto: 'Legacy Bloqueado',
      bloqueado: true,
    });
    const cliOtro = await crearClienteFixture(tenantA.id, {
      telefonoWhatsapp: '6777-8888',
      nombreCompleto: 'Otro Legacy',
    });

    await runInTenantScope(appDb, tenantA.id, async () => {
      // 1. Alta con formato distinto al legacy -> 409 (no crea duplicado)
      await expect(
        clientesService.create({
          nombreCompleto: 'Duplicado Alta',
          telefonoWhatsapp: '50765551234',
        }),
      ).rejects.toThrow(ConflictException);

      // 2. findOrCreatePublico con +507 encuentra al cliente bloqueado antiguo -> no crea otro ni salta bloqueo
      const pub = await clientesService.findOrCreatePublico({
        nombreCompleto: 'Intento Saltar Bloqueo',
        telefonoWhatsapp: '+50766667777',
      });
      expect(pub.id).toBe(cliLegacyBloqueado.id);

      // 3. PATCH a un número de otro cliente en formato distinto -> 409
      await expect(
        clientesService.update(cliOtro.id, {
          telefonoWhatsapp: '+50765551234',
        }),
      ).rejects.toThrow(ConflictException);

      // 4. PATCH del mismo cliente legacy hacia su propio E.164 funciona y guarda E.164
      const normalizadoSelf = await clientesService.update(cliLegacyGuion.id, {
        telefonoWhatsapp: '6555-1234',
      });
      expect(normalizadoSelf.telefonoWhatsapp).toBe('+50765551234');

      // 5. Alta nueva guarda en E.164
      const nuevo = await clientesService.create({
        nombreCompleto: 'Nuevo Local',
        telefonoWhatsapp: '6888 9999',
      });
      expect(nuevo.telefonoWhatsapp).toBe('+50768889999');

      // 6. Búsqueda por dígitos encuentra tanto legacy (6777-8888) como E.164 (+50768889999)
      const porLocal = await clientesService.findAll('67778888');
      expect(porLocal.some((c) => c.id === cliOtro.id)).toBe(true);

      const por507 = await clientesService.findAll('+507 6777-8888');
      expect(por507.some((c) => c.id === cliOtro.id)).toBe(true);

      const porGuion = await clientesService.findAll('6888-9999');
      expect(porGuion.some((c) => c.id === nuevo.id)).toBe(true);

      // 7. DatosService.importarClientes hace merge por dígitos y crea nuevos en E.164
      const reporte = await datosService.importarClientes(
        'NombreCompleto,TelefonoWhatsApp\nOtro Actualizado,+50767778888\nImportado Nuevo,6999-1111',
      );
      expect(reporte.actualizados).toBe(1);
      expect(reporte.creados).toBe(1);
      expect(reporte.rechazados).toBe(0);

      const importado =
        await clientesService.findIdByTelefonoExacto('69991111');
      expect(importado).toBeDefined();
      const filaImportada = await clientesService.findOne(importado!.id);
      expect(filaImportada.telefonoWhatsapp).toBe('+50769991111');
    });
  });

  it('TransaccionesService inicia Yappy por totalFacturado + propina en centavos y valida cobro mixto contra Postgres real', async () => {
    const srv = await crearServicioFixture(tenantA.id, { precioBase: '15.10' });
    const cli = await crearClienteFixture(tenantA.id);
    const citaMix = await crearCitaFixture(tenantA.id, empA.id, {
      servicioId: srv.id,
      clienteId: cli.id,
    });
    const citaYappy = await crearCitaFixture(tenantA.id, empA.id, {
      servicioId: srv.id,
      clienteId: cli.id,
    });

    await runInTenantScope(appDb, tenantA.id, async () => {
      await expect(
        transaccionesService.cobrarCita(citaMix.id, {
          metodoPago: 'mixto',
          montoEfectivoIngresado: 17.3,
          propinaEmpleado: 2.2,
        }),
      ).rejects.toThrow(BadRequestException);

      const txMix = await transaccionesService.cobrarCita(citaMix.id, {
        metodoPago: 'mixto',
        montoEfectivoIngresado: 10,
        propinaEmpleado: 2.2,
      });
      expect(txMix.montoEfectivoIngresado).toBe('10.00');

      yappyStub.initiatePayment.mockClear();
      const txYappy = await transaccionesService.cobrarCita(citaYappy.id, {
        metodoPago: 'yappy',
        propinaEmpleado: 2.2,
      });
      expect(yappyStub.initiatePayment).toHaveBeenCalledWith(
        tenantA.id,
        expect.any(String),
        17.3,
      );
      expect(txYappy.totalFacturado).toBe('15.10');
      expect(txYappy.propinaEmpleado).toBe('2.20');
    });
  });

  it('HorariosService.deleteBloqueo respeta aislamiento multi-tenant, protege lock_reserva, audita con enum 0031 y emite AGENDA_ACTUALIZADA', async () => {
    const inicio = new Date('2026-12-20T09:00:00-05:00');
    const fin = new Date('2026-12-21T18:00:00-05:00');

    const bloqueoAdminA = await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.createBloqueo({
        empleadoId: empA.id,
        inicio: inicio.toISOString(),
        fin: fin.toISOString(),
        tipo: 'vacaciones',
        motivo: 'Vacaciones navideñas',
      }),
    );

    const [lockReservaA] = await runInTenantScope(appDb, tenantA.id, (tx) =>
      tx
        .insert(schema.bloqueosTemporales)
        .values({
          tenantId: tenantA.id,
          empleadoId: empA.id,
          inicio: new Date('2026-12-22T10:00:00-05:00'),
          fin: new Date('2026-12-22T10:30:00-05:00'),
          tipo: 'lock_reserva',
          origen: 'sistema',
          expiraEn: new Date(Date.now() + 600_000),
        })
        .returning(),
    );

    const bloqueoAdminB = await runInTenantScope(appDb, tenantB.id, () =>
      horariosService.createBloqueo({
        empleadoId: empB.id,
        inicio: new Date('2026-12-23T09:00:00-05:00').toISOString(),
        fin: new Date('2026-12-23T12:00:00-05:00').toISOString(),
        tipo: 'permiso_personal',
      }),
    );

    eventEmitterStub.emit.mockClear();

    await runInTenantScope(appDb, tenantA.id, async () => {
      // No puede borrar bloqueo de otro tenant (RLS + filtro tenantId -> 404)
      await expect(
        horariosService.deleteBloqueo(
          bloqueoAdminB.id,
          adminA.id,
          '127.0.0.1',
          'jest-int',
        ),
      ).rejects.toThrow(NotFoundException);

      // No puede borrar lock_reserva -> 400
      await expect(
        horariosService.deleteBloqueo(
          lockReservaA.id,
          adminA.id,
          '127.0.0.1',
          'jest-int',
        ),
      ).rejects.toThrow(BadRequestException);

      // Sí borra el bloqueo administrativo propio
      const res = await horariosService.deleteBloqueo(
        bloqueoAdminA.id,
        adminA.id,
        '127.0.0.1',
        'jest-int',
      );
      expect(res).toEqual({ success: true, id: bloqueoAdminA.id });

      const restantes = await horariosService.getBloqueosVigentes(empA.id);
      expect(restantes.some((b) => b.id === bloqueoAdminA.id)).toBe(false);
    });

    expect(eventEmitterStub.emit).toHaveBeenCalledTimes(2);

    const logs = await runInTenantScope(appDb, tenantA.id, (tx) =>
      tx
        .select()
        .from(schema.auditLogs)
        .where(
          and(
            eq(schema.auditLogs.tenantId, tenantA.id),
            eq(schema.auditLogs.registroId, bloqueoAdminA.id),
            eq(schema.auditLogs.accion, 'eliminar_bloqueo'),
          ),
        ),
    );
    expect(logs).toHaveLength(1);
    expect(logs[0].tablaAfectada).toBe('bloqueos_temporales');
  });
});
