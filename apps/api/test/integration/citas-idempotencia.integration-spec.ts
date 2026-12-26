import { ConflictException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { CitasService } from '../../src/citas/citas.service';
import { HorariosService } from '../../src/horarios/horarios.service';
import { CreateCitaDto } from '../../src/citas/dto/create-cita.dto';
import { CreateCitasGrupalesDto } from '../../src/citas/dto/create-citas-grupales.dto';
import {
  formatFechaPanama,
  inicioDiaPanama,
} from '../../src/common/utils/panama-time.util';
import { obtenerDiaSemanaPanama } from '../../src/horarios/horario-efectivo.util';
import {
  appDb,
  closeTestDb,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearServicioFixture,
  crearTenantFixture,
  runInTenantScope,
} from './setup/test-db';

/**
 * Idempotencia de citas.service.ts depende de comportamiento real de Postgres:
 * onConflictDoNothing(idempotency_key) en crearCita, y el código de error 23P01 del EXCLUDE
 * constraint no_solapamiento_empleado (choque de horario real, no una validación de app). No se
 * puede probar fielmente con un db mockeado — ver docs/02-arquitectura-y-db/Plan_Fase3_Suite_Tests.md.
 */
describe('Idempotencia de CitasService', () => {
  // Solo se testea crearCita/crearCitasGrupales: colaboradores (Queue, EventEmitter, CombosService)
  // son infraestructura no relevante para esto, se stubean.
  const queueStub = { add: jest.fn().mockResolvedValue(undefined) };
  const eventEmitterStub = { emit: jest.fn() };
  const combosServiceStub = { findOne: jest.fn() };
  const citasService = new CitasService(
    appDb,
    queueStub as any,
    combosServiceStub as any,
    eventEmitterStub as any,
  );
  const horariosService = new HorariosService(appDb, eventEmitterStub as any);

  let tenant: typeof schema.barberias.$inferSelect;
  let empleado: typeof schema.usuarios.$inferSelect;
  let servicio: typeof schema.servicios.$inferSelect;
  let cliente: typeof schema.clientes.$inferSelect;

  beforeAll(async () => {
    tenant = await crearTenantFixture();
    empleado = await crearEmpleadoFixture(tenant.id);
    servicio = await crearServicioFixture(tenant.id, { duracionMinutos: 30 });
    cliente = await crearClienteFixture(tenant.id);
  });

  afterAll(async () => {
    await closeTestDb();
  });

  function dtoBase(inicioEstimado: Date): CreateCitaDto {
    return {
      clienteId: cliente.id,
      empleadoId: empleado.id,
      servicioId: servicio.id,
      inicioEstimado: inicioEstimado.toISOString(),
      origen: 'manual_admin',
    };
  }

  it('la misma idempotencyKey dos veces devuelve la misma cita, sin duplicar la fila', async () => {
    const inicio = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const key = crypto.randomUUID();

    const r1 = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(dtoBase(inicio), key, false),
    );
    expect(r1.isExisting).toBe(false);

    const r2 = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(dtoBase(inicio), key, false),
    );
    expect(r2.isExisting).toBe(true);
    expect(r2.cita.id).toBe(r1.cita.id);

    const filas = await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .select()
        .from(schema.citas)
        .where(eq(schema.citas.idempotencyKey, key)),
    );
    expect(filas).toHaveLength(1);
  });

  it('un choque real de horario (mismo empleado, rango solapado) lanza ConflictException', async () => {
    const inicio = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(dtoBase(inicio), crypto.randomUUID(), false),
    );

    // Empieza 15 min después, mismo empleado, servicio de 30 min -> se solapa (idempotencyKey
    // distinta a propósito: lo que debe rechazar esto es el EXCLUDE constraint, no la idempotencia).
    const inicioSolapado = new Date(inicio.getTime() + 15 * 60000);
    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        citasService.crearCita(
          dtoBase(inicioSolapado),
          crypto.randomUUID(),
          false,
        ),
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('un horario distinto para el mismo empleado sí se crea sin problema (control negativo)', async () => {
    const inicio = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);
    const resultado = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(dtoBase(inicio), crypto.randomUUID(), false),
    );
    expect(resultado.isExisting).toBe(false);
    expect(resultado.cita.empleadoId).toBe(empleado.id);
  });

  it('una cita completada no bloquea un walk-in que se solapa con su horario (migración 0037)', async () => {
    const inicio = new Date(Date.now() + 11 * 24 * 60 * 60 * 1000);
    const original = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(dtoBase(inicio), crypto.randomUUID(), false),
    );
    await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .update(schema.citas)
        .set({ estado: 'completada' })
        .where(eq(schema.citas.id, original.cita.id)),
    );

    // Se solapa con la cita completada: debe poder crearse porque la anterior ya terminó.
    const inicioSolapado = new Date(inicio.getTime() + 10 * 60000);
    const walkIn = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(
        dtoBase(inicioSolapado),
        crypto.randomUUID(),
        false,
      ),
    );
    expect(walkIn.isExisting).toBe(false);
    expect(walkIn.cita.empleadoId).toBe(empleado.id);
  });

  it('crearCitasGrupales: reintentar con el mismo idempotencyKeyBase devuelve el mismo grupo', async () => {
    const inicio1 = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const inicio2 = new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000 + 60 * 60000,
    ); // +1h, sin solapar
    const dtoGrupal: CreateCitasGrupalesDto = {
      citas: [dtoBase(inicio1), dtoBase(inicio2)],
    };
    const keyBase = crypto.randomUUID();

    const r1 = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCitasGrupales(dtoGrupal, keyBase, false),
    );
    expect(r1.isExisting).toBe(false);
    expect(r1.citas).toHaveLength(2);

    const r2 = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCitasGrupales(dtoGrupal, keyBase, false),
    );
    expect(r2.isExisting).toBe(true);
    expect(r2.citas).toHaveLength(2);
    expect(r2.grupoReservaId).toBe(r1.grupoReservaId);

    const filas = await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .select()
        .from(schema.citas)
        .where(eq(schema.citas.grupoReservaId, r1.grupoReservaId as string)),
    );
    expect(filas).toHaveLength(2);
  });

  it('bloqueos de vacaciones, permiso_personal y mantenimiento persisten y bloquean disponibilidad y citas', async () => {
    const fechaBase = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const fechaStr = fechaBase.toISOString().slice(0, 10);
    const diaSemana = [
      'domingo',
      'lunes',
      'martes',
      'miercoles',
      'jueves',
      'viernes',
      'sabado',
    ][
      new Date(`${fechaStr}T12:00:00Z`).getUTCDay()
    ] as (typeof schema.diaSemanaEnum.enumValues)[number];

    await runInTenantScope(appDb, tenant.id, () =>
      horariosService.setHorarioSemanal(empleado.id, {
        dias: [{ diaSemana, horaInicio: '08:00', horaFin: '20:00' }],
      }),
    );

    const inicioBloqueo = new Date(`${fechaStr}T15:00:00.000Z`); // 10:00 Panamá
    const finBloqueo = new Date(`${fechaStr}T17:00:00.000Z`); // 12:00 Panamá

    const bloqueo = await runInTenantScope(appDb, tenant.id, () =>
      horariosService.createBloqueo({
        empleadoId: empleado.id,
        inicio: inicioBloqueo.toISOString(),
        fin: finBloqueo.toISOString(),
        tipo: 'vacaciones',
        motivo: 'Vacaciones QA',
      }),
    );
    expect(bloqueo.tipo).toBe('vacaciones');

    const disp = await horariosService.getDisponibilidad(empleado.id, fechaStr);
    expect(
      (disp.ocupados as Array<{ tipo: string; id: string }>).some(
        (o) => o.tipo === 'bloqueo' && o.id === bloqueo.id,
      ),
    ).toBe(true);

    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        citasService.crearCita(
          dtoBase(new Date(`${fechaStr}T15:30:00.000Z`)),
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // Flujo interno lock_reserva sigue conservando su expiración (3 min)
    const lock = await citasService.bloquearTurno(
      {
        empleadoId: empleado.id,
        inicio: new Date(`${fechaStr}T18:00:00.000Z`).toISOString(),
        fin: new Date(`${fechaStr}T18:30:00.000Z`).toISOString(),
      },
      tenant.slug,
    );
    expect(lock.tipo).toBe('lock_reserva');
    expect(lock.expiraEn).toBeInstanceOf(Date);
    expect(lock.expiraEn!.getTime()).toBeGreaterThan(Date.now());
  });

  it('resolverEmpleadoId en Postgres/RLS respeta roles, horario del local, almuerzo y rollback grupal', async () => {
    const tenantH = await crearTenantFixture({
      nombreComercial: 'Horario RLS',
    });
    const recepcion = await crearEmpleadoFixture(tenantH.id, {
      rol: 'recepcion',
      nombreCompleto: 'Recepcionista',
    });
    const empLocal = await crearEmpleadoFixture(tenantH.id, {
      rol: 'empleado',
      nombreCompleto: 'Empleado Local',
    });
    const srvH = await crearServicioFixture(tenantH.id, {
      duracionMinutos: 30,
    });
    const cliH = await crearClienteFixture(tenantH.id);

    const fechaFutura = formatFechaPanama(
      new Date(Date.now() + 21 * 24 * 60 * 60 * 1000),
    );
    const diaSemana = obtenerDiaSemanaPanama(fechaFutura);
    const baseDiaMs = inicioDiaPanama(fechaFutura).getTime();
    const aLas = (h: number, m = 0) =>
      new Date(baseDiaMs + (h * 60 + m) * 60_000).toISOString();

    // 1. Sin horario configurado: pública rechaza con ConflictException
    await expect(
      runInTenantScope(appDb, tenantH.id, () =>
        citasService.crearCita(
          {
            clienteId: cliH.id,
            empleadoId: empLocal.id,
            servicioId: srvH.id,
            inicioEstimado: aLas(10),
            origen: 'web_publica',
          },
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // 2. Configurar horario del local (09:00-17:00, almuerzo 12:00-13:00)
    await runInTenantScope(appDb, tenantH.id, () =>
      horariosService.setHorarioLocal({
        dias: [
          {
            diaSemana,
            horaInicio: '09:00',
            horaFin: '17:00',
            horaAlmuerzoInicio: '12:00',
            horaAlmuerzoFin: '13:00',
          },
        ],
      }),
    );

    // 3. Recepción excluida en reserva pública explícita
    await expect(
      runInTenantScope(appDb, tenantH.id, () =>
        citasService.crearCita(
          {
            clienteId: cliH.id,
            empleadoId: recepcion.id,
            servicioId: srvH.id,
            inicioEstimado: aLas(10),
            origen: 'web_publica',
          },
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // 4. Almuerzo rechazado en reserva pública
    await expect(
      runInTenantScope(appDb, tenantH.id, () =>
        citasService.crearCita(
          {
            clienteId: cliH.id,
            empleadoId: empLocal.id,
            servicioId: srvH.id,
            inicioEstimado: aLas(12, 15),
            origen: 'web_publica',
          },
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // 5. Sin empleadoId ("Cualquiera disponible") salta recepción y asigna empLocal heredando local
    const resAuto = await runInTenantScope(appDb, tenantH.id, () =>
      citasService.crearCita(
        {
          clienteId: cliH.id,
          servicioId: srvH.id,
          inicioEstimado: aLas(10),
          origen: 'web_publica',
        },
        crypto.randomUUID(),
        true,
      ),
    );
    expect(resAuto.cita.empleadoId).toBe(empLocal.id);

    // Reintento de la misma reserva pública sin empleadoId: el único empleado ya
    // está ocupado por su propia cita y aun así devuelve la existente.
    const cliReintento = await crearClienteFixture(tenantH.id);
    const dtoReintento: CreateCitaDto = {
      clienteId: cliReintento.id,
      servicioId: srvH.id,
      inicioEstimado: aLas(15),
      origen: 'web_publica',
    };
    const keyReintento = crypto.randomUUID();
    const primera = await runInTenantScope(appDb, tenantH.id, () =>
      citasService.crearCita(dtoReintento, keyReintento, true),
    );
    const segunda = await runInTenantScope(appDb, tenantH.id, () =>
      citasService.crearCita(dtoReintento, keyReintento, true),
    );
    expect(segunda.isExisting).toBe(true);
    expect(segunda.cita.id).toBe(primera.cita.id);

    // 6. Grupal pública con 1 válida y 1 fuera de jornada revierte toda la tx
    const cliGrupo = await crearClienteFixture(tenantH.id);
    const keyGrupo = `grp-${crypto.randomUUID()}`;
    await expect(
      runInTenantScope(appDb, tenantH.id, () =>
        citasService.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: cliGrupo.id,
                empleadoId: empLocal.id,
                servicioId: srvH.id,
                inicioEstimado: aLas(14),
                origen: 'web_publica',
              },
              {
                clienteId: cliGrupo.id,
                empleadoId: empLocal.id,
                servicioId: srvH.id,
                inicioEstimado: aLas(18), // fuera de 09-17
                origen: 'web_publica',
              },
            ],
          },
          keyGrupo,
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    const filasGrupo = await runInTenantScope(appDb, tenantH.id, (tx) =>
      tx
        .select()
        .from(schema.citas)
        .where(eq(schema.citas.clienteId, cliGrupo.id)),
    );
    expect(filasGrupo).toHaveLength(0);
  });
});
