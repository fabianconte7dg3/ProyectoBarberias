import * as crypto from 'crypto';
import { ConflictException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { TransaccionesService } from '../../src/transacciones/transacciones.service';
import { YappyService } from '../../src/yappy/yappy.service';
import {
  appDb,
  closeTestDb,
  crearCitaFixture,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearServicioFixture,
  crearTenantFixture,
  runInTenantScope,
  superDb,
} from './setup/test-db';

const ENCRYPTION_KEY =
  process.env.APP_SECRET || '12345678901234567890123456789012';

function encryptSecret(text: string): string {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(
    'aes-256-cbc',
    Buffer.from(ENCRYPTION_KEY),
    iv,
  );
  const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
  return `${iv.toString('hex')}:${encrypted.toString('hex')}`;
}

function buildIpnHash(
  orderId: string,
  status: string,
  domain: string,
  secretKey: string,
): string {
  return crypto
    .createHmac('sha256', secretKey)
    .update(`${orderId}${status}${domain}`)
    .digest('hex');
}

describe('Concurrencia Yappy IPN, cobrarGrupo y Yappy manual (Postgres real)', () => {
  const dgiStub = {
    emitirFacturaAsync: jest.fn().mockResolvedValue(undefined),
  };
  const productosStub = { descontarStockAtomico: jest.fn() };
  const yappyService = new YappyService(dgiStub as any);
  const transaccionesService = new TransaccionesService(
    yappyService,
    dgiStub as any,
    productosStub as any,
  );

  let tenantComercial: typeof schema.barberias.$inferSelect;
  let empleadoComercial: typeof schema.usuarios.$inferSelect;
  let servicioComercial: typeof schema.servicios.$inferSelect;
  const SECRET_KEY = 'secreto-integracion-yappy';
  const DOMAIN = 'test.volumetrix.pa';

  beforeAll(async () => {
    tenantComercial = await crearTenantFixture();
    empleadoComercial = await crearEmpleadoFixture(tenantComercial.id, {
      porcentajeComision: '50',
    });
    servicioComercial = await crearServicioFixture(tenantComercial.id, {
      precioBase: '20.00',
    });
    await superDb.insert(schema.yappyConfig).values({
      tenantId: tenantComercial.id,
      modo: 'comercial',
      merchantId: 'MERCH-123',
      secretKeyCifrada: encryptSecret(SECRET_KEY),
    });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('dos webhooks IPN simultáneos (individual) no duplican totalAsistencias ni totalGastado', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const cita = await crearCitaFixture(
      tenantComercial.id,
      empleadoComercial.id,
      {
        servicioId: servicioComercial.id,
        clienteId: cliente.id,
      },
    );

    const cobro = await runInTenantScope(appDb, tenantComercial.id, () =>
      transaccionesService.cobrarCita(cita.id, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    const orderId = cobro.yappyOrderId!;
    const hash = buildIpnHash(orderId, 'E', DOMAIN, SECRET_KEY);

    await Promise.all([
      yappyService.processIpn(orderId, 'E', hash, DOMAIN, appDb),
      yappyService.processIpn(orderId, 'E', hash, DOMAIN, appDb),
    ]);

    const [clienteActualizado] = await runInTenantScope(
      appDb,
      tenantComercial.id,
      (tx) =>
        tx
          .select()
          .from(schema.clientes)
          .where(eq(schema.clientes.id, cliente.id)),
    );
    expect(clienteActualizado.totalAsistencias).toBe(1);
    expect(clienteActualizado.totalGastado).toBe('20.00');
  });

  it('si processIpn falla tras reclamar en Postgres, hace rollback y permite reintento legítimo', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const cita = await crearCitaFixture(
      tenantComercial.id,
      empleadoComercial.id,
      {
        servicioId: servicioComercial.id,
        clienteId: cliente.id,
      },
    );

    const cobro = await runInTenantScope(appDb, tenantComercial.id, () =>
      transaccionesService.cobrarCita(cita.id, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    const orderId = cobro.yappyOrderId!;
    const hash = buildIpnHash(orderId, 'E', DOMAIN, SECRET_KEY);

    // Simular fallo después del UPDATE atómico sobre transacciones dentro de la misma tx real
    const failingDb = {
      execute: appDb.execute.bind(appDb),
      transaction: (cb: (tx: any) => Promise<unknown>) =>
        appDb.transaction(async (realTx) => {
          let updateCalls = 0;
          const wrappedTx = new Proxy(realTx, {
            get(target, prop, receiver) {
              if (prop === 'update') {
                return (table: unknown) => {
                  updateCalls += 1;
                  if (updateCalls === 2) {
                    throw new Error('Fallo simulado tras reclamo');
                  }
                  return target.update(table as any);
                };
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          return cb(wrappedTx);
        }),
    };

    await expect(
      yappyService.processIpn(orderId, 'E', hash, DOMAIN, failingDb as any),
    ).rejects.toThrow('Fallo simulado tras reclamo');

    // El rollback dejó yappy_webhook_received_at en NULL -> el reintento legítimo funciona
    await yappyService.processIpn(orderId, 'E', hash, DOMAIN, appDb);

    const [clienteActualizado] = await runInTenantScope(
      appDb,
      tenantComercial.id,
      (tx) =>
        tx
          .select()
          .from(schema.clientes)
          .where(eq(schema.clientes.id, cliente.id)),
    );
    expect(clienteActualizado.totalAsistencias).toBe(1);
    expect(clienteActualizado.totalGastado).toBe('20.00');
  });

  it('dos webhooks IPN simultáneos (grupal) no duplican totalAsistencias ni totalGastado', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const empleado2 = await crearEmpleadoFixture(tenantComercial.id, {
      porcentajeComision: '40',
    });
    const grupoId = crypto.randomUUID();
    await crearCitaFixture(tenantComercial.id, empleadoComercial.id, {
      servicioId: servicioComercial.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });
    await crearCitaFixture(tenantComercial.id, empleado2.id, {
      servicioId: servicioComercial.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });

    const cobro = await runInTenantScope(appDb, tenantComercial.id, () =>
      transaccionesService.cobrarGrupo(grupoId, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    const orderId = cobro.yappyOrderId!;
    const hash = buildIpnHash(orderId, 'E', DOMAIN, SECRET_KEY);

    await Promise.all([
      yappyService.processIpn(orderId, 'E', hash, DOMAIN, appDb),
      yappyService.processIpn(orderId, 'E', hash, DOMAIN, appDb),
    ]);

    const [clienteActualizado] = await runInTenantScope(
      appDb,
      tenantComercial.id,
      (tx) =>
        tx
          .select()
          .from(schema.clientes)
          .where(eq(schema.clientes.id, cliente.id)),
    );
    expect(clienteActualizado.totalAsistencias).toBe(2);
    expect(clienteActualizado.totalGastado).toBe('40.00');
  });

  it('dos cobros grupales concurrentes con distinto idempotencyKey crean una sola transacción y no duplican totales', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const empleado2 = await crearEmpleadoFixture(tenantComercial.id);
    const grupoId = crypto.randomUUID();
    await crearCitaFixture(tenantComercial.id, empleadoComercial.id, {
      servicioId: servicioComercial.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });
    await crearCitaFixture(tenantComercial.id, empleado2.id, {
      servicioId: servicioComercial.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });

    const resultados = await Promise.allSettled([
      runInTenantScope(appDb, tenantComercial.id, () =>
        transaccionesService.cobrarGrupo(grupoId, {
          metodoPago: 'efectivo',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
      runInTenantScope(appDb, tenantComercial.id, () =>
        transaccionesService.cobrarGrupo(grupoId, {
          metodoPago: 'efectivo',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    ]);

    const exitosos = resultados.filter((r) => r.status === 'fulfilled');
    const fallidos = resultados.filter((r) => r.status === 'rejected');
    expect(exitosos).toHaveLength(1);
    expect(fallidos).toHaveLength(1);
    expect(fallidos[0].reason).toBeInstanceOf(ConflictException);

    const txs = await runInTenantScope(appDb, tenantComercial.id, (tx) =>
      tx
        .select()
        .from(schema.transacciones)
        .where(eq(schema.transacciones.grupoReservaId, grupoId)),
    );
    expect(txs).toHaveLength(1);

    const [clienteActualizado] = await runInTenantScope(
      appDb,
      tenantComercial.id,
      (tx) =>
        tx
          .select()
          .from(schema.clientes)
          .where(eq(schema.clientes.id, cliente.id)),
    );
    expect(clienteActualizado.totalAsistencias).toBe(2);
    expect(clienteActualizado.totalGastado).toBe('40.00');
  });

  it('rechaza cobrar en efectivo (grupal o individual) tras iniciar Yappy grupal', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const empleado2 = await crearEmpleadoFixture(tenantComercial.id);
    const grupoId = crypto.randomUUID();
    const citaA = await crearCitaFixture(
      tenantComercial.id,
      empleadoComercial.id,
      {
        servicioId: servicioComercial.id,
        clienteId: cliente.id,
        grupoReservaId: grupoId,
      },
    );
    await crearCitaFixture(tenantComercial.id, empleado2.id, {
      servicioId: servicioComercial.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });

    await runInTenantScope(appDb, tenantComercial.id, () =>
      transaccionesService.cobrarGrupo(grupoId, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    await expect(
      runInTenantScope(appDb, tenantComercial.id, () =>
        transaccionesService.cobrarGrupo(grupoId, {
          metodoPago: 'efectivo',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    ).rejects.toThrow(ConflictException);

    await expect(
      runInTenantScope(appDb, tenantComercial.id, () =>
        transaccionesService.cobrarCita(citaA.id, {
          metodoPago: 'efectivo',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    ).rejects.toThrow(ConflictException);

    const txs = await runInTenantScope(appDb, tenantComercial.id, (tx) =>
      tx
        .select()
        .from(schema.transacciones)
        .where(eq(schema.transacciones.grupoReservaId, grupoId)),
    );
    expect(txs).toHaveLength(1);
  });

  it('Yappy en modo manual completa citas y suma totales en cliente (individual, combo y grupal) sin duplicar', async () => {
    const tenantManual = await crearTenantFixture();
    await superDb.insert(schema.yappyConfig).values({
      tenantId: tenantManual.id,
      modo: 'manual',
      numeroPersonal: '6111-2222',
    });
    const emp1 = await crearEmpleadoFixture(tenantManual.id, {
      porcentajeComision: '50',
    });
    const emp2 = await crearEmpleadoFixture(tenantManual.id, {
      porcentajeComision: '40',
    });
    const svc1 = await crearServicioFixture(tenantManual.id, {
      precioBase: '20.00',
    });
    const svc2 = await crearServicioFixture(tenantManual.id, {
      precioBase: '10.00',
    });
    const [combo] = await superDb
      .insert(schema.combos)
      .values({
        tenantId: tenantManual.id,
        nombre: 'Combo Manual',
        precioTotal: '25.00',
      })
      .returning();
    await superDb.insert(schema.comboServicios).values([
      {
        tenantId: tenantManual.id,
        comboId: combo.id,
        servicioId: svc1.id,
        orden: 0,
        precioAsignado: '15.00',
      },
      {
        tenantId: tenantManual.id,
        comboId: combo.id,
        servicioId: svc2.id,
        orden: 1,
        precioAsignado: '10.00',
      },
    ]);
    const cliente = await crearClienteFixture(tenantManual.id);

    // 1. Individual con retry idempotente
    const citaInd = await crearCitaFixture(tenantManual.id, emp1.id, {
      servicioId: svc1.id,
      clienteId: cliente.id,
    });
    const keyInd = crypto.randomUUID();
    await runInTenantScope(appDb, tenantManual.id, () =>
      transaccionesService.cobrarCita(citaInd.id, {
        metodoPago: 'yappy',
        idempotencyKey: keyInd,
      }),
    );
    await runInTenantScope(appDb, tenantManual.id, () =>
      transaccionesService.cobrarCita(citaInd.id, {
        metodoPago: 'yappy',
        idempotencyKey: keyInd,
      }),
    );

    // 2. Grupal (combo $25 + servicio $20)
    const grupoId = crypto.randomUUID();
    await crearCitaFixture(tenantManual.id, emp1.id, {
      comboId: combo.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });
    await crearCitaFixture(tenantManual.id, emp2.id, {
      servicioId: svc1.id,
      clienteId: cliente.id,
      grupoReservaId: grupoId,
    });
    await runInTenantScope(appDb, tenantManual.id, () =>
      transaccionesService.cobrarGrupo(grupoId, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    const [clienteActualizado] = await runInTenantScope(
      appDb,
      tenantManual.id,
      (tx) =>
        tx
          .select()
          .from(schema.clientes)
          .where(eq(schema.clientes.id, cliente.id)),
    );
    expect(clienteActualizado.totalAsistencias).toBe(3);
    expect(clienteActualizado.totalGastado).toBe('65.00');
  });

  it('IPNs C y X de Yappy no cancelan una cita que ya está completada en Postgres', async () => {
    const cliente = await crearClienteFixture(tenantComercial.id);
    const cita = await crearCitaFixture(
      tenantComercial.id,
      empleadoComercial.id,
      {
        servicioId: servicioComercial.id,
        clienteId: cliente.id,
      },
    );

    const cobro = await runInTenantScope(appDb, tenantComercial.id, () =>
      transaccionesService.cobrarCita(cita.id, {
        metodoPago: 'yappy',
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    const orderId = cobro.yappyOrderId!;

    // Primero se completa por webhook E
    const hashE = buildIpnHash(orderId, 'E', DOMAIN, SECRET_KEY);
    await yappyService.processIpn(orderId, 'E', hashE, DOMAIN, appDb);

    // Luego llegan IPNs C y X tardíos o fuera de orden
    const hashC = buildIpnHash(orderId, 'C', DOMAIN, SECRET_KEY);
    const hashX = buildIpnHash(orderId, 'X', DOMAIN, SECRET_KEY);
    await yappyService.processIpn(orderId, 'C', hashC, DOMAIN, appDb);
    await yappyService.processIpn(orderId, 'X', hashX, DOMAIN, appDb);

    const [citaEnDb] = await runInTenantScope(appDb, tenantComercial.id, (tx) =>
      tx
        .select({ estado: schema.citas.estado })
        .from(schema.citas)
        .where(eq(schema.citas.id, cita.id)),
    );
    expect(citaEnDb.estado).toBe('completada');
  });
});
