import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { HorariosService } from '../../src/horarios/horarios.service';
import {
  appDb,
  closeTestDb,
  crearEmpleadoFixture,
  crearTenantFixture,
  runInTenantScope,
} from './setup/test-db';

function proximaFechaParaDia(diaObjetivo: number): string {
  const base = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const diff = (diaObjetivo - base.getUTCDay() + 7) % 7;
  const target = new Date(base.getTime() + diff * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

describe('Horario del local y herencia en HorariosService (integración)', () => {
  const eventEmitterStub = { emit: jest.fn() };
  const horariosService = new HorariosService(appDb, eventEmitterStub as any);

  let tenantA: typeof schema.barberias.$inferSelect;
  let tenantB: typeof schema.barberias.$inferSelect;
  let tenantSinLocal: typeof schema.barberias.$inferSelect;

  let empSinPropio: typeof schema.usuarios.$inferSelect;
  let empConPropio: typeof schema.usuarios.$inferSelect;
  let empDiaInactivo: typeof schema.usuarios.$inferSelect;
  let empSinLocal: typeof schema.usuarios.$inferSelect;

  const fechaLunes = proximaFechaParaDia(1);
  const fechaMartes = proximaFechaParaDia(2);
  const fechaDomingo = proximaFechaParaDia(0);

  beforeAll(async () => {
    tenantA = await crearTenantFixture({ nombreComercial: 'Local A' });
    tenantB = await crearTenantFixture({ nombreComercial: 'Local B' });
    tenantSinLocal = await crearTenantFixture({
      nombreComercial: 'Local Sin Horario',
    });

    empSinPropio = await crearEmpleadoFixture(tenantA.id, {
      nombreCompleto: 'Empleado Heredado',
    });
    empConPropio = await crearEmpleadoFixture(tenantA.id, {
      nombreCompleto: 'Empleado Propio',
    });
    empDiaInactivo = await crearEmpleadoFixture(tenantA.id, {
      nombreCompleto: 'Empleado Día Inactivo',
    });
    empSinLocal = await crearEmpleadoFixture(tenantSinLocal.id, {
      nombreCompleto: 'Empleado Sin Local',
    });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('aislamiento RLS en horarios_local: un tenant no ve ni puede insertar filas de otro tenant', async () => {
    await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.setHorarioLocal({
        dias: [
          {
            diaSemana: 'lunes',
            horaInicio: '09:00',
            horaFin: '18:00',
            horaAlmuerzoInicio: '13:00',
            horaAlmuerzoFin: '14:00',
          },
          {
            diaSemana: 'martes',
            horaInicio: '09:00',
            horaFin: '17:00',
          },
        ],
      }),
    );

    const vistoDesdeB = await runInTenantScope(appDb, tenantB.id, () =>
      horariosService.getHorarioLocal(),
    );
    expect(vistoDesdeB).toHaveLength(0);

    let errRls: unknown;
    try {
      await runInTenantScope(appDb, tenantB.id, (tx) =>
        tx.insert(schema.horariosLocal).values({
          tenantId: tenantA.id,
          diaSemana: 'miercoles',
          horaInicio: '09:00',
          horaFin: '17:00',
          activo: true,
        }),
      );
    } catch (err) {
      errRls = err;
    }
    expect(errRls).toBeDefined();

    const fueraDeScope = await appDb.select().from(schema.horariosLocal);
    expect(fueraDeScope).toHaveLength(0);
  });

  it('sin horario del local ni horario propio, la disponibilidad sigue siendo false (comportamiento previo)', async () => {
    const disp = await horariosService.getDisponibilidad(
      empSinLocal.id,
      fechaLunes,
    );
    expect(disp).toEqual({
      disponible: false,
      jornada: null,
      ocupados: [],
      almuerzo: null,
    });
  });

  it('empleado sin filas en horarios hereda el horario del local para días activos y queda cerrado en días inactivos', async () => {
    const dispLunes = await horariosService.getDisponibilidad(
      empSinPropio.id,
      fechaLunes,
    );
    expect(dispLunes.disponible).toBe(true);
    expect(dispLunes.jornada).toEqual({
      inicio: '09:00:00',
      fin: '18:00:00',
    });
    expect(dispLunes.almuerzo).toEqual(
      expect.objectContaining({
        strInicio: '13:00',
        strFin: '14:00',
      }),
    );

    const dispDomingo = await horariosService.getDisponibilidad(
      empSinPropio.id,
      fechaDomingo,
    );
    expect(dispDomingo).toEqual({
      disponible: false,
      jornada: null,
      ocupados: [],
      almuerzo: null,
    });
  });

  it('empleado con horario propio manda sobre el local, incluso si un día propio está ausente o inactivo', async () => {
    // empConPropio solo trabaja los martes 10:00-14:00 -> lunes debe quedar cerrado (no hereda local)
    await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.setHorarioSemanal(empConPropio.id, {
        dias: [
          {
            diaSemana: 'martes',
            horaInicio: '10:00',
            horaFin: '14:00',
          },
        ],
      }),
    );

    const dispLunes = await horariosService.getDisponibilidad(
      empConPropio.id,
      fechaLunes,
    );
    expect(dispLunes.disponible).toBe(false);

    const dispMartes = await horariosService.getDisponibilidad(
      empConPropio.id,
      fechaMartes,
    );
    expect(dispMartes.disponible).toBe(true);
    expect(dispMartes.jornada).toEqual({
      inicio: '10:00:00',
      fin: '14:00:00',
    });

    // empDiaInactivo tiene lunes con activo=false explícito -> no debe heredar el lunes del local
    await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.setHorarioSemanal(empDiaInactivo.id, {
        dias: [
          {
            diaSemana: 'lunes',
            activo: false,
            horaInicio: '09:00',
            horaFin: '18:00',
          },
        ],
      }),
    );

    const dispInactivo = await horariosService.getDisponibilidad(
      empDiaInactivo.id,
      fechaLunes,
    );
    expect(dispInactivo.disponible).toBe(false);

    const filasPropias = await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.getHorarioSemanal(empDiaInactivo.id),
    );
    expect(filasPropias).toHaveLength(1);
    expect(filasPropias[0].activo).toBe(false);
  });

  it('deleteHorarioSemanal quita las filas propias del empleado y vuelve a heredar el horario del local', async () => {
    await runInTenantScope(appDb, tenantA.id, () =>
      horariosService.deleteHorarioSemanal(empConPropio.id),
    );

    const filasRestantes = await runInTenantScope(appDb, tenantA.id, (tx) =>
      tx
        .select()
        .from(schema.horarios)
        .where(eq(schema.horarios.empleadoId, empConPropio.id)),
    );
    expect(filasRestantes).toHaveLength(0);

    const dispLunes = await horariosService.getDisponibilidad(
      empConPropio.id,
      fechaLunes,
    );
    expect(dispLunes.disponible).toBe(true);
    expect(dispLunes.jornada).toEqual({
      inicio: '09:00:00',
      fin: '18:00:00',
    });
  });
});
