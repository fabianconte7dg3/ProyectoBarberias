import * as fs from 'fs';
import * as path from 'path';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { AuditService } from '../../src/audit/audit.service';
import { CitasService } from '../../src/citas/citas.service';
import { NotasClinicasService } from '../../src/notas-clinicas/notas-clinicas.service';
import { RecetasService } from '../../src/recetas/recetas.service';
import type { UsuarioClinico } from '../../src/notas-clinicas/acceso-clinico';
import { formatFechaPanama } from '../../src/common/utils/panama-time.util';
import {
  appDb,
  closeTestDb,
  crearCitaFixture,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearTenantFixture,
  runInTenantScope,
  superDb,
  superPool,
} from './setup/test-db';

const MEDICAMENTOS = [
  {
    nombre: 'Amoxicilina',
    dosis: '250 mg',
    frecuencia: 'cada 12 horas',
    duracion: '7 días',
  },
];

async function crearNegocio(industria: 'veterinaria' | 'clinica_medica') {
  const tenant = await crearTenantFixture({ industria });
  const admin = await crearEmpleadoFixture(tenant.id, { rol: 'admin' });
  const autor = await crearEmpleadoFixture(tenant.id, {
    nombreCompleto: 'Dra. Autora',
    registroProfesional: 'MV-123',
  });
  const colega = await crearEmpleadoFixture(tenant.id);
  const recepcion = await crearEmpleadoFixture(tenant.id, { rol: 'recepcion' });
  const cliente = await crearClienteFixture(tenant.id);
  const [paciente, otroPaciente] = await superDb
    .insert(schema.pacientes)
    .values(
      ['Luna', 'Toby'].map((nombre) => ({
        tenantId: tenant.id,
        clienteId: cliente.id,
        nombre,
        camposPersonalizados: { especie: 'Perro' },
      })),
    )
    .returning();
  const cita = await crearCitaFixture(tenant.id, autor.id, {
    clienteId: cliente.id,
    pacienteId: paciente.id,
    notas: 'Cojea de una pata',
  });
  const como = (u: typeof schema.usuarios.$inferSelect): UsuarioClinico => ({
    userId: u.id,
    rol: u.rol,
  });
  return {
    tenant,
    paciente,
    otroPaciente,
    cita,
    admin: como(admin),
    autor: como(autor),
    colega: como(colega),
    recepcion: como(recepcion),
  };
}

describe('Historia clínica y recetas (integración)', () => {
  const notas = new NotasClinicasService();
  const recetas = new RecetasService(new AuditService(appDb));
  const citasService = new CitasService(
    appDb,
    { add: jest.fn(), remove: jest.fn() } as any,
    { findOne: jest.fn() } as any,
    { emit: jest.fn() } as any,
  );

  let vet: Awaited<ReturnType<typeof crearNegocio>>;
  let otraVet: Awaited<ReturnType<typeof crearNegocio>>;
  let clinica: Awaited<ReturnType<typeof crearNegocio>>;

  const en = <T>(
    n: { tenant: { id: string } },
    fn: () => Promise<T>,
  ): Promise<T> => runInTenantScope(appDb, n.tenant.id, fn);

  beforeAll(async () => {
    vet = await crearNegocio('veterinaria');
    otraVet = await crearNegocio('veterinaria');
    clinica = await crearNegocio('clinica_medica');
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('veterinaria: la consulta (con o sin cita) la ven dirección y veterinarios; recepción y soporte no', async () => {
    const sinCita = await en(vet, () =>
      notas.create(
        { pacienteId: vet.paciente.id, motivo: 'Control' },
        vet.admin,
      ),
    );
    expect(sinCita.citaId).toBeNull();

    // Sin motivo propio se conserva el de la cita
    await en(vet, () =>
      notas.create(
        {
          citaId: vet.cita.id,
          pacienteId: vet.paciente.id,
          diagnostico: 'Esguince',
        },
        vet.autor,
      ),
    );

    for (const user of [vet.admin, vet.autor, vet.colega]) {
      const historia = await en(vet, () =>
        notas.findByPaciente(vet.paciente.id, user),
      );
      expect(historia.map((n) => [n.motivo, n.empleadoNombre])).toEqual([
        ['Cojea de una pata', 'Dra. Autora'],
        ['Control', 'Empleado de Test'],
      ]);
      await expect(
        en(vet, () => notas.findFullByCita(vet.cita.id, user)),
      ).resolves.toMatchObject({ diagnostico: 'Esguince' });
    }

    for (const user of [vet.recepcion, { ...vet.admin, imp: true }]) {
      const intentos: Array<() => Promise<unknown>> = [
        () => notas.findByPaciente(vet.paciente.id, user),
        () => notas.findFullByCita(vet.cita.id, user),
        () => notas.findMisNotas(user),
        () => notas.create({ pacienteId: vet.paciente.id, motivo: 'x' }, user),
        () => recetas.findByPaciente(vet.paciente.id, user),
        () =>
          recetas.create(
            { pacienteId: vet.paciente.id, medicamentos: MEDICAMENTOS },
            user,
          ),
      ];
      for (const intento of intentos) {
        await expect(en(vet, intento)).rejects.toThrow(/clínic/i);
      }
    }
  });

  it('otros rubros: sigue viendo el contenido solo el autor y no hay recetas', async () => {
    await en(clinica, () =>
      notas.create(
        {
          citaId: clinica.cita.id,
          pacienteId: clinica.paciente.id,
          diagnostico: 'Privado',
        },
        clinica.autor,
      ),
    );

    await expect(
      en(clinica, () => notas.findFullByCita(clinica.cita.id, clinica.autor)),
    ).resolves.toMatchObject({ diagnostico: 'Privado' });
    for (const user of [clinica.admin, clinica.colega, clinica.recepcion]) {
      await expect(
        en(clinica, () => notas.findFullByCita(clinica.cita.id, user)),
      ).rejects.toThrow('Solo el profesional');
      await expect(
        en(clinica, () => notas.findMisNotas(user)),
      ).resolves.toEqual([]);
    }
    await expect(
      en(clinica, () =>
        notas.findByPaciente(clinica.paciente.id, clinica.admin),
      ),
    ).rejects.toThrow('solo para veterinarias');
    await expect(
      en(clinica, () =>
        recetas.create(
          { pacienteId: clinica.paciente.id, medicamentos: MEDICAMENTOS },
          clinica.autor,
        ),
      ),
    ).rejects.toThrow('solo están disponibles para veterinarias');
  });

  it('paciente, cita y consulta deben ser del mismo negocio y entre sí', async () => {
    const ajena = await en(otraVet, () =>
      notas.create(
        { pacienteId: otraVet.paciente.id, motivo: 'Ajena' },
        otraVet.autor,
      ),
    );
    const deToby = await en(vet, () =>
      notas.create(
        { pacienteId: vet.otroPaciente.id, motivo: 'De Toby' },
        vet.autor,
      ),
    );
    const receta = (extra: { pacienteId?: string; notaId?: string }) =>
      en(vet, () =>
        recetas.create(
          { pacienteId: vet.paciente.id, medicamentos: MEDICAMENTOS, ...extra },
          vet.autor,
        ),
      );
    const consulta = (extra: { pacienteId?: string; citaId?: string }) =>
      en(vet, () =>
        notas.create(
          { pacienteId: vet.paciente.id, motivo: 'x', ...extra },
          vet.autor,
        ),
      );

    await expect(receta({ pacienteId: otraVet.paciente.id })).rejects.toThrow(
      'Paciente no encontrado',
    );
    await expect(receta({ notaId: ajena.id })).rejects.toThrow(
      'Consulta no encontrada',
    );
    await expect(receta({ notaId: deToby.id })).rejects.toThrow(
      'otro paciente',
    );
    await expect(consulta({ citaId: otraVet.cita.id })).rejects.toThrow(
      'Cita no encontrada',
    );
    await expect(
      consulta({ pacienteId: vet.otroPaciente.id, citaId: vet.cita.id }),
    ).rejects.toThrow('otro paciente');
  });

  it('receta: datos para imprimir, aislamiento entre negocios y anulación con auditoría', async () => {
    const { id } = await en(vet, () =>
      recetas.create(
        {
          pacienteId: vet.paciente.id,
          medicamentos: MEDICAMENTOS,
          indicaciones: 'Reposo',
        },
        vet.autor,
      ),
    );

    const detalle = await en(vet, () => recetas.findOne(id, vet.colega));
    expect(detalle).toMatchObject({
      fecha: formatFechaPanama(new Date()),
      medicamentos: MEDICAMENTOS,
      indicaciones: 'Reposo',
      anuladaAt: null,
      negocio: { nombre: 'Tenant de Test' },
      mascota: { nombre: 'Luna', especie: 'Perro' },
      profesional: { nombre: 'Dra. Autora', registroProfesional: 'MV-123' },
    });

    await expect(
      en(otraVet, () => recetas.findOne(id, otraVet.admin)),
    ).rejects.toThrow('Receta no encontrada');
    await expect(
      en(otraVet, () => recetas.anular(id, otraVet.admin)),
    ).rejects.toThrow('Receta no encontrada');
    await expect(
      en(otraVet, () => recetas.findByPaciente(vet.paciente.id, otraVet.admin)),
    ).resolves.toEqual([]);
    await expect(
      en(otraVet, () => notas.findByPaciente(vet.paciente.id, otraVet.admin)),
    ).resolves.toEqual([]);

    const primera = await en(vet, () => recetas.anular(id, vet.colega));
    const segunda = await en(vet, () => recetas.anular(id, vet.admin));
    expect(primera.anuladaAt).toBeInstanceOf(Date);
    expect(segunda.anuladaAt).toEqual(primera.anuladaAt);

    const logs = await superDb
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.registroId, id),
          eq(schema.auditLogs.accion, 'anular_receta'),
        ),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0].usuarioId).toBe(vet.colega.userId);
    expect(JSON.stringify(logs[0])).not.toContain('Amoxicilina');
  });

  it('la agenda avisa que la cita ya tiene consulta, sin contenido y no a recepción', async () => {
    const dia = formatFechaPanama(vet.cita.inicioEstimado);
    const [paraVet, paraRecepcion] = await en(vet, async () => [
      await citasService.obtenerCitasAgenda({
        user: vet.autor,
        fechaStr: dia,
      }),
      await citasService.obtenerCitasAgenda({
        user: vet.recepcion,
        fechaStr: dia,
      }),
    ]);

    expect(paraVet.find((c) => c.id === vet.cita.id)?.tieneConsulta).toBe(true);
    expect(paraRecepcion.find((c) => c.id === vet.cita.id)?.tieneConsulta).toBe(
      false,
    );
  });

  it('la receta lleva la dirección del negocio solo cuando existe y sin tocar a otros negocios', async () => {
    const { id } = await en(vet, () =>
      recetas.create(
        { pacienteId: vet.paciente.id, medicamentos: MEDICAMENTOS },
        vet.autor,
      ),
    );
    const antes = await en(vet, () => recetas.findOne(id, vet.autor));
    expect(antes.negocio.direccion).toBeNull();

    await superDb
      .update(schema.barberias)
      .set({ direccion: 'Calle 5, local 2' })
      .where(eq(schema.barberias.id, vet.tenant.id));
    const despues = await en(vet, () => recetas.findOne(id, vet.autor));
    expect(despues.negocio.direccion).toBe('Calle 5, local 2');

    const [otra] = await superDb
      .select({ direccion: schema.barberias.direccion })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, otraVet.tenant.id));
    expect(otra.direccion).toBeNull();
  });

  it('la agenda se puede filtrar por mascota y distingue las citas con consulta', async () => {
    const hoy = new Date();
    const inicio = (h: number) => new Date(hoy.getTime() + h * 3600_000);
    const [deLuna, deToby] = await Promise.all(
      [vet.paciente, vet.otroPaciente].map((p, i) =>
        crearCitaFixture(vet.tenant.id, vet.autor.userId, {
          clienteId: p.clienteId,
          pacienteId: p.id,
          inicioEstimado: inicio(i + 1),
          finEstimado: inicio(i + 1.5),
        }),
      ),
    );
    await en(vet, () =>
      notas.create(
        { citaId: deLuna.id, pacienteId: vet.paciente.id, motivo: 'Ligada' },
        vet.autor,
      ),
    );

    const dia = formatFechaPanama(inicio(1));
    const soloLuna = await en(vet, () =>
      citasService.obtenerCitasAgenda({
        user: vet.autor,
        fechaStr: dia,
        pacienteId: vet.paciente.id,
      }),
    );
    expect(soloLuna.every((c) => c.pacienteId === vet.paciente.id)).toBe(true);
    expect(soloLuna.find((c) => c.id === deLuna.id)?.tieneConsulta).toBe(true);
    expect(soloLuna.find((c) => c.id === deToby.id)).toBeUndefined();

    const deOtroNegocio = await en(otraVet, () =>
      citasService.obtenerCitasAgenda({
        user: otraVet.autor,
        fechaStr: dia,
        pacienteId: vet.paciente.id,
      }),
    );
    expect(deOtroNegocio).toEqual([]);
  });

  it('la base de datos aísla por RLS y solo permite anular (sin editar ni borrar)', async () => {
    const { id } = await en(vet, () =>
      recetas.create(
        { pacienteId: vet.paciente.id, medicamentos: MEDICAMENTOS },
        vet.autor,
      ),
    );
    const comoApp = (negocio: typeof vet, consulta: ReturnType<typeof sql>) =>
      appDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT set_config('app.current_tenant_id', ${negocio.tenant.id}, true)`,
        );
        return (await tx.execute(consulta)).rows;
      });

    await expect(
      comoApp(otraVet, sql`SELECT id FROM recetas WHERE id = ${id}`),
    ).resolves.toEqual([]);
    await expect(
      comoApp(
        otraVet,
        sql`INSERT INTO recetas (tenant_id, paciente_id, empleado_id, fecha, medicamentos)
            VALUES (${vet.tenant.id}, ${vet.paciente.id}, ${vet.autor.userId}, CURRENT_DATE, '[{}]')`,
      ),
    ).rejects.toThrow();

    for (const consulta of [
      sql`DELETE FROM recetas WHERE id = ${id}`,
      sql`UPDATE recetas SET indicaciones = 'otra' WHERE id = ${id}`,
      sql`UPDATE notas_clinicas SET diagnostico = 'otro'`,
      sql`DELETE FROM notas_clinicas`,
    ]) {
      await expect(comoApp(vet, consulta)).rejects.toMatchObject({
        cause: { code: '42501' },
      });
    }

    await en(vet, () => recetas.anular(id, vet.admin));
    // "Desanular" no toca ninguna fila
    await expect(
      comoApp(
        vet,
        sql`UPDATE recetas SET anulada_at = NULL, anulada_por = NULL WHERE id = ${id} RETURNING id`,
      ),
    ).resolves.toEqual([]);
  });

  it('la migración 0035 se puede re-ejecutar y deja la dirección opcional', async () => {
    const migracion = fs.readFileSync(
      path.join(
        __dirname,
        '../../src/database/migrations/0035_direccion_negocio.sql',
      ),
      'utf8',
    );
    await superPool.query(migracion);
    await superPool.query(migracion);

    const { rows } = await superPool.query(
      `SELECT is_nullable, character_maximum_length FROM information_schema.columns
       WHERE table_name = 'barberias' AND column_name = 'direccion'`,
    );
    expect(rows).toEqual([
      { is_nullable: 'YES', character_maximum_length: 200 },
    ]);
  });

  it('la migración 0033 se puede re-ejecutar sin abrir permisos', async () => {
    const migracion = fs.readFileSync(
      path.join(
        __dirname,
        '../../src/database/migrations/0033_historia_clinica_recetas.sql',
      ),
      'utf8',
    );
    await superPool.query(migracion);
    await superPool.query(migracion);

    const { rows } = await superPool.query(
      `SELECT table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) AS permisos
       FROM information_schema.role_table_grants
       WHERE grantee = 'app_user' AND table_name IN ('recetas', 'notas_clinicas')
       GROUP BY table_name ORDER BY table_name`,
    );
    expect(rows).toEqual([
      { table_name: 'notas_clinicas', permisos: 'INSERT,SELECT' },
      { table_name: 'recetas', permisos: 'INSERT,SELECT' },
    ]);
  });
});
