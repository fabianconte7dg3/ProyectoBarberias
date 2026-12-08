import * as fs from 'fs';
import * as path from 'path';
import { eq, sql } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { CitasService } from '../../src/citas/citas.service';
import { PacientesService } from '../../src/pacientes/pacientes.service';
import { RegistrosSaludService } from '../../src/registros-salud/registros-salud.service';
import {
  formatFechaPanama,
  inicioDiaPanama,
} from '../../src/common/utils/panama-time.util';
import { sumarDiasFecha } from '../../src/registros-salud/carnet-salud.utils';
import {
  appDb,
  closeTestDb,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearServicioFixture,
  crearTenantFixture,
  runInTenantScope,
  superDb,
  superPool,
} from './setup/test-db';

function extraerMensajeError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const conCausa = err as { cause?: { message?: string }; message?: string };
  return conCausa.cause?.message ?? conCausa.message ?? '';
}

describe('Número de expediente por negocio (integración)', () => {
  const pacientesService = new PacientesService();
  const registrosSaludService = new RegistrosSaludService(appDb);
  const queueStub = {
    add: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const eventEmitterStub = { emit: jest.fn() };
  const combosServiceStub = { findOne: jest.fn() };
  const citasService = new CitasService(
    appDb,
    queueStub as any,
    combosServiceStub as any,
    eventEmitterStub as any,
  );

  let vetA: typeof schema.barberias.$inferSelect;
  let vetAEmp: typeof schema.usuarios.$inferSelect;
  let vetAServicio: typeof schema.servicios.$inferSelect;
  let vetACliente: typeof schema.clientes.$inferSelect;

  let vetB: typeof schema.barberias.$inferSelect;
  let vetBCliente: typeof schema.clientes.$inferSelect;

  let vetConc1: typeof schema.barberias.$inferSelect;
  let vetConc1Cliente: typeof schema.clientes.$inferSelect;
  let vetConc2: typeof schema.barberias.$inferSelect;
  let vetConc2Cliente: typeof schema.clientes.$inferSelect;

  beforeAll(async () => {
    vetA = await crearTenantFixture({
      nombreComercial: 'Vet Expediente A',
      industria: 'veterinaria',
    });
    vetAEmp = await crearEmpleadoFixture(vetA.id);
    vetAServicio = await crearServicioFixture(vetA.id, { duracionMinutos: 30 });
    vetACliente = await crearClienteFixture(vetA.id, {
      nombreCompleto: 'Carlos Expediente',
      telefonoWhatsapp: '+50761119999',
    });

    const dias = schema.diaSemanaEnum.enumValues;
    await superDb.insert(schema.horariosLocal).values(
      dias.map((diaSemana) => ({
        tenantId: vetA.id,
        diaSemana,
        horaInicio: '07:00',
        horaFin: '22:00',
        activo: true,
      })),
    );

    vetB = await crearTenantFixture({
      nombreComercial: 'Vet Expediente B',
      industria: 'veterinaria',
    });
    vetBCliente = await crearClienteFixture(vetB.id, {
      nombreCompleto: 'Lucía B',
      telefonoWhatsapp: '+50762223333',
    });

    vetConc1 = await crearTenantFixture({
      nombreComercial: 'Vet Concurrencia 1',
      industria: 'veterinaria',
    });
    vetConc1Cliente = await crearClienteFixture(vetConc1.id);

    vetConc2 = await crearTenantFixture({
      nombreComercial: 'Vet Concurrencia 2',
      industria: 'veterinaria',
    });
    vetConc2Cliente = await crearClienteFixture(vetConc2.id);
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('asigna numeración independiente por negocio en todas las vías de alta y no reutiliza números', async () => {
    const pA1 = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Luna',
        camposPersonalizados: { especie: 'Perro', microchip: 'MC_50%UNO' },
      }),
    );
    const pA2 = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Toby',
        camposPersonalizados: { especie: 'Perro', microchip: 'MCX500DOS' },
      }),
    );
    const pB1 = await runInTenantScope(appDb, vetB.id, () =>
      pacientesService.create({
        clienteId: vetBCliente.id,
        nombre: 'Milo',
        camposPersonalizados: { especie: 'Gato' },
      }),
    );

    expect(pA1.numeroExpediente).toBe(1);
    expect(pA2.numeroExpediente).toBe(2);
    expect(pB1.numeroExpediente).toBe(1);

    // Segunda vía de alta: creación implícita desde CitasService.crearCita
    const fechaManana = formatFechaPanama(
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    );
    const inicioCita = new Date(
      inicioDiaPanama(fechaManana).getTime() + 10 * 60 * 60 * 1000,
    );
    await runInTenantScope(appDb, vetA.id, () =>
      citasService.crearCita(
        {
          clienteId: vetACliente.id,
          empleadoId: vetAEmp.id,
          servicioId: vetAServicio.id,
          inicioEstimado: inicioCita.toISOString(),
          origen: 'web_publica',
          notas: 'Consulta inicial',
          pacienteNombre: 'Kira',
          pacienteEspecie: 'Perro',
        },
        crypto.randomUUID(),
        true,
      ),
    );

    const listaA = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.findAllByCliente(vetACliente.id),
    );
    const pA3 = listaA.find((p) => p.nombre === 'Kira');
    expect(pA3?.numeroExpediente).toBe(3);

    // Aunque la app o SQL intenten fijar numero_expediente = 999 en INSERT, el trigger lo ignora
    const [pA4] = await runInTenantScope(appDb, vetA.id, (tx) =>
      tx
        .insert(schema.pacientes)
        .values({
          tenantId: vetA.id,
          clienteId: vetACliente.id,
          nombre: 'Rocky',
          numeroExpediente: 999,
        })
        .returning(),
    );
    expect(pA4.numeroExpediente).toBe(4);

    // Al eliminar el #4 o desactivar el #3, nunca se reutiliza ningún número
    await superDb
      .delete(schema.pacientes)
      .where(eq(schema.pacientes.id, pA4.id));
    await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.update(pA3!.id, { activo: false }),
    );

    const pA5 = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Nala',
      }),
    );
    expect(pA5.numeroExpediente).toBe(5);
  });

  it('impide modificar numero_expediente desde app_user y desde trigger, y aísla la tabla contador', async () => {
    const p = await runInTenantScope(appDb, vetB.id, () =>
      pacientesService.create({
        clienteId: vetBCliente.id,
        nombre: 'Simba',
      }),
    );

    // La base bloquea el cambio desde la aplicación (trigger de inmutabilidad)
    let errAppUpdate: unknown;
    try {
      await runInTenantScope(appDb, vetB.id, (tx) =>
        tx.execute(
          sql`UPDATE pacientes SET numero_expediente = 77 WHERE id = ${p.id}::uuid`,
        ),
      );
    } catch (err) {
      errAppUpdate = err;
    }
    expect(errAppUpdate).toBeDefined();
    expect(extraerMensajeError(errAppUpdate)).toMatch(/inmutable/i);

    // También lo bloquea para un superusuario
    let errSuperUpdate: unknown;
    try {
      await superDb.execute(
        sql`UPDATE pacientes SET numero_expediente = 77 WHERE id = ${p.id}::uuid`,
      );
    } catch (err) {
      errSuperUpdate = err;
    }
    expect(errSuperUpdate).toBeDefined();
    expect(extraerMensajeError(errSuperUpdate)).toMatch(/inmutable/i);

    // app_user no puede leer ni modificar pacientes_expediente_contadores (con o sin tenant)
    for (const op of [
      () =>
        runInTenantScope(appDb, vetB.id, (tx) =>
          tx.execute(sql`SELECT * FROM pacientes_expediente_contadores`),
        ),
      () => appDb.execute(sql`SELECT * FROM pacientes_expediente_contadores`),
      () =>
        runInTenantScope(appDb, vetB.id, (tx) =>
          tx.execute(
            sql`UPDATE pacientes_expediente_contadores SET ultimo_numero = 0`,
          ),
        ),
      () =>
        runInTenantScope(appDb, vetB.id, (tx) =>
          tx.execute(
            sql`INSERT INTO pacientes_expediente_contadores (tenant_id, ultimo_numero) VALUES (${vetB.id}::uuid, 1)`,
          ),
        ),
    ]) {
      let err: unknown;
      try {
        await op();
      } catch (e) {
        err = e;
      }
      expect(err).toBeDefined();
      expect(extraerMensajeError(err)).toMatch(/permission denied/i);
    }

    // Defensa en profundidad: RLS habilitado y forzado en la tabla contador
    const rlsRes = await superPool.query<{
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relrowsecurity, relforcerowsecurity
       FROM pg_class
       WHERE relname = 'pacientes_expediente_contadores'`,
    );
    expect(rlsRes.rows[0]).toEqual({
      relrowsecurity: true,
      relforcerowsecurity: true,
    });
  });

  it('soporta altas concurrentes en frío y entre múltiples negocios sin duplicados ni huecos', async () => {
    const N = 12;
    const lotes = await Promise.all([
      ...Array.from({ length: N }, (_, idx) =>
        runInTenantScope(appDb, vetConc1.id, () =>
          pacientesService.create({
            clienteId: vetConc1Cliente.id,
            nombre: `Conc1-${idx}`,
          }),
        ),
      ),
      ...Array.from({ length: N }, (_, idx) =>
        runInTenantScope(appDb, vetConc2.id, () =>
          pacientesService.create({
            clienteId: vetConc2Cliente.id,
            nombre: `Conc2-${idx}`,
          }),
        ),
      ),
    ]);

    const nums1 = lotes
      .filter((p) => p.tenantId === vetConc1.id)
      .map((p) => p.numeroExpediente)
      .sort((a, b) => a - b);
    const nums2 = lotes
      .filter((p) => p.tenantId === vetConc2.id)
      .map((p) => p.numeroExpediente)
      .sort((a, b) => a - b);

    const esperado = Array.from({ length: N }, (_, i) => i + 1);
    expect(nums1).toEqual(esperado);
    expect(nums2).toEqual(esperado);
  });

  it('re-ejecutar la migración 0032 sobre una base en uso es idempotente y no retrocede el contador', async () => {
    const pAntes = await runInTenantScope(appDb, vetB.id, () =>
      pacientesService.create({
        clienteId: vetBCliente.id,
        nombre: 'UltimoAntesDeRemigrar',
      }),
    );
    const numBorrado = pAntes.numeroExpediente;
    await superDb
      .delete(schema.pacientes)
      .where(eq(schema.pacientes.id, pAntes.id));

    const sql0032 = fs.readFileSync(
      path.resolve(
        __dirname,
        '../../src/database/migrations/0032_numero_expediente.sql',
      ),
      'utf8',
    );
    await superPool.query(sql0032);

    const pDespues = await runInTenantScope(appDb, vetB.id, () =>
      pacientesService.create({
        clienteId: vetBCliente.id,
        nombre: 'DespuesDeRemigrar',
      }),
    );
    expect(pDespues.numeroExpediente).toBe(numBorrado + 1);
  });

  it('expone numeroExpediente en listado, ficha, próximas dosis y carnet público, y busca por EXP, microchip y teléfono', async () => {
    const hoy = formatFechaPanama(new Date());

    // Buscar por «EXP-0002», «exp2» y «2» encuentra a Toby (exp 2 en vetA)
    for (const q of ['EXP-0002', 'exp2', '2']) {
      const res = await runInTenantScope(appDb, vetA.id, () =>
        pacientesService.buscarVeterinaria({ q }),
      );
      const encontrado = res.items.some(
        (i) => i.nombre === 'Toby' && i.numeroExpediente === 2,
      );
      expect(encontrado).toBe(true);
      expect(res.items.some((i) => i.nombre === 'Luna')).toBe(false);
    }

    // Buscar por microchip parcial escapando % y _
    const porMicrochipExacto = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.buscarVeterinaria({ q: '_50%' }),
    );
    expect(porMicrochipExacto.total).toBe(1);
    expect(porMicrochipExacto.items[0].nombre).toBe('Luna');
    expect(porMicrochipExacto.items[0].numeroExpediente).toBe(1);

    // Un teléfono escrito con guiones o espacios encuentra a la mascota del dueño
    for (const q of ['6111-9999', '+507 6111 9999']) {
      const res = await runInTenantScope(appDb, vetA.id, () =>
        pacientesService.buscarVeterinaria({ q }),
      );
      expect(res.items.some((i) => i.nombre === 'Toby')).toBe(true);
    }

    // Buscar por teléfono completo (11 dígitos) y corto (8 dígitos) no falla ni rompe nada
    const porTelLargo = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.buscarVeterinaria({ q: '50761119999' }),
    );
    expect(porTelLargo.total).toBeGreaterThanOrEqual(2);

    const porTelCorto = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.buscarVeterinaria({ q: '61119999' }),
    );
    expect(porTelCorto.total).toBeGreaterThanOrEqual(2);

    // Ficha, próximas dosis y carnet público incluyen numeroExpediente
    const luna = porMicrochipExacto.items[0];
    const ficha = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.obtenerFicha(luna.id),
    );
    expect(ficha.paciente.numeroExpediente).toBe(1);

    await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        luna.id,
        {
          tipo: 'vacuna',
          fecha: hoy,
          nombre: 'Rabia',
          proximaDosis: sumarDiasFecha(hoy, 7),
        },
        { userId: vetAEmp.id, rol: 'admin' },
      ),
    );
    const proximas = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.obtenerProximas(30),
    );
    const proxLuna = proximas.find((p) => p.pacienteId === luna.id);
    expect(proxLuna?.pacienteNumeroExpediente).toBe(1);

    const { token } = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.generarCarnetEnlace(luna.id, false),
    );
    const carnet = await registrosSaludService.obtenerCarnetPublico(
      vetA.slug,
      token,
    );
    expect(carnet.mascota.numeroExpediente).toBe(1);
  });
});
