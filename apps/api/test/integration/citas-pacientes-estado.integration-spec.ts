import { BadRequestException, ConflictException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { CitasService } from '../../src/citas/citas.service';
import {
  formatFechaPanama,
  inicioDiaPanama,
} from '../../src/common/utils/panama-time.util';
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

describe('CitasService - Captura pública de pacientes y bloqueo de estado completada (integración)', () => {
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

  let vetTenant: typeof schema.barberias.$inferSelect;
  let vetEmpleado: typeof schema.usuarios.$inferSelect;
  let vetServicio: typeof schema.servicios.$inferSelect;
  let vetCliente: typeof schema.clientes.$inferSelect;

  let clinicaTenant: typeof schema.barberias.$inferSelect;
  let clinicaEmpleado: typeof schema.usuarios.$inferSelect;
  let clinicaServicio: typeof schema.servicios.$inferSelect;
  let clinicaCliente: typeof schema.clientes.$inferSelect;

  let barbTenant: typeof schema.barberias.$inferSelect;
  let barbEmpleado: typeof schema.usuarios.$inferSelect;
  let barbServicio: typeof schema.servicios.$inferSelect;
  let barbCliente: typeof schema.clientes.$inferSelect;

  beforeAll(async () => {
    vetTenant = await crearTenantFixture({
      industria: 'veterinaria',
      terminologiaEmpleado: 'Veterinario',
      terminologiaServicio: 'Consulta',
      terminologiaCliente: 'Dueño de mascota',
      configCamposPersonalizados: [
        {
          entidad: 'paciente',
          clave: 'especie',
          etiqueta: 'Especie',
          tipo: 'texto',
          requerido: true,
        },
      ],
    });
    vetEmpleado = await crearEmpleadoFixture(vetTenant.id);
    vetServicio = await crearServicioFixture(vetTenant.id, {
      duracionMinutos: 30,
    });
    vetCliente = await crearClienteFixture(vetTenant.id);

    clinicaTenant = await crearTenantFixture({
      industria: 'clinica_medica',
      terminologiaEmpleado: 'Doctor',
      terminologiaServicio: 'Consulta',
      terminologiaCliente: 'Paciente',
    });
    clinicaEmpleado = await crearEmpleadoFixture(clinicaTenant.id);
    clinicaServicio = await crearServicioFixture(clinicaTenant.id, {
      duracionMinutos: 30,
    });
    clinicaCliente = await crearClienteFixture(clinicaTenant.id);

    barbTenant = await crearTenantFixture({ industria: 'barberia' });
    barbEmpleado = await crearEmpleadoFixture(barbTenant.id);
    barbServicio = await crearServicioFixture(barbTenant.id, {
      duracionMinutos: 30,
    });
    barbCliente = await crearClienteFixture(barbTenant.id);

    // Las reservas públicas requieren horario efectivo configurado (propio o del local).
    // Configuramos horario amplio del local para los 7 días de Panamá.
    const dias = schema.diaSemanaEnum.enumValues;
    for (const tid of [vetTenant.id, clinicaTenant.id, barbTenant.id]) {
      await superDb.insert(schema.horariosLocal).values(
        dias.map((diaSemana) => ({
          tenantId: tid,
          diaSemana,
          horaInicio: '07:00',
          horaFin: '22:00',
          activo: true,
        })),
      );
    }
  });

  const diaPanamaEnHora = (diasAdelante: number, horaPanama: number): Date => {
    const fecha = formatFechaPanama(
      new Date(Date.now() + diasAdelante * 24 * 60 * 60 * 1000),
    );
    return new Date(
      inicioDiaPanama(fecha).getTime() + horaPanama * 60 * 60 * 1000,
    );
  };

  afterAll(async () => {
    await closeTestDb();
  });

  it('veterinaria pública: busca-o-crea paciente por nombre normalizado sin sobrescribir ni exponer IDs, y muestra nombre en agenda', async () => {
    const inicio1 = diaPanamaEnHora(2, 9);
    const r1 = await runInTenantScope(appDb, vetTenant.id, () =>
      citasService.crearCita(
        {
          clienteId: vetCliente.id,
          empleadoId: vetEmpleado.id,
          servicioId: vetServicio.id,
          inicioEstimado: inicio1.toISOString(),
          origen: 'web_publica',
          notas: 'Chequeo anual',
          pacienteNombre: '  Firulais  ',
          pacienteEspecie: 'Perro',
        },
        crypto.randomUUID(),
        true,
      ),
    );

    expect(r1.isExisting).toBe(false);
    expect(r1.cita).not.toHaveProperty('pacienteId');
    expect(r1.cita).not.toHaveProperty('clienteId');
    expect(r1.cita).not.toHaveProperty('tokenCliente');

    // Segunda cita para el mismo cliente con variación de mayúsculas/acentos y otra especie:
    // debe reutilizar el mismo paciente SIN sobrescribir nombre ni camposPersonalizados.
    // (La cita anterior quedó confirmada? No, está pendiente de confirmar si > 4h, así que
    // usamos un segundo cliente o confirmamos la cita 1 para permitir agendar otra.)
    await runInTenantScope(appDb, vetTenant.id, async (tx) => {
      await tx
        .update(schema.citas)
        .set({ confirmada: true })
        .where(eq(schema.citas.id, r1.cita.id));
    });

    const inicio2 = new Date(inicio1.getTime() + 2 * 60 * 60 * 1000);
    const r2 = await runInTenantScope(appDb, vetTenant.id, () =>
      citasService.crearCita(
        {
          clienteId: vetCliente.id,
          empleadoId: vetEmpleado.id,
          servicioId: vetServicio.id,
          inicioEstimado: inicio2.toISOString(),
          origen: 'web_publica',
          notas: 'Refuerzo vacuna',
          pacienteNombre: 'fÍrulais',
          pacienteEspecie: 'Gato',
        },
        crypto.randomUUID(),
        true,
      ),
    );
    expect(r2.isExisting).toBe(false);

    const [pacientesCliente, agenda] = await runInTenantScope(
      appDb,
      vetTenant.id,
      async (tx) => {
        const pacs = await tx
          .select()
          .from(schema.pacientes)
          .where(eq(schema.pacientes.clienteId, vetCliente.id));
        const citasAgenda = await citasService.obtenerCitasAgenda({
          user: { userId: vetEmpleado.id, rol: 'empleado' },
          // La agenda filtra por dia de Panama, no por dia UTC.
          fechaStr: new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Panama',
          }).format(inicio1),
        });
        return [pacs, citasAgenda] as const;
      },
    );

    expect(pacientesCliente).toHaveLength(1);
    expect(pacientesCliente[0].nombre).toBe('Firulais');
    expect(pacientesCliente[0].camposPersonalizados).toEqual({
      especie: 'Perro',
    });

    const citaAgenda = agenda.find((c) => c.id === r1.cita.id);
    expect(citaAgenda?.pacienteNombre).toBe('Firulais');
    expect(citaAgenda?.pacienteId).toBe(pacientesCliente[0].id);
  });

  it('veterinaria pública: revierte el paciente si la cita choca por horario (23P01) y respeta límite de mascotas por cliente', async () => {
    const clienteLimite = await crearClienteFixture(vetTenant.id);
    const inicioBase = diaPanamaEnHora(4, 8);

    // Ocupar un horario con una cita existente
    await crearCitaFixture(vetTenant.id, vetEmpleado.id, {
      clienteId: vetCliente.id,
      servicioId: vetServicio.id,
      inicioEstimado: inicioBase,
      finEstimado: new Date(inicioBase.getTime() + 30 * 60000),
      confirmada: true,
    });

    // Intentar reservar en el mismo horario con mascota nueva -> debe fallar 409 y NO crear paciente huérfano
    await expect(
      runInTenantScope(appDb, vetTenant.id, () =>
        citasService.crearCita(
          {
            clienteId: clienteLimite.id,
            empleadoId: vetEmpleado.id,
            servicioId: vetServicio.id,
            inicioEstimado: inicioBase.toISOString(),
            origen: 'web_publica',
            notas: 'Urgencia',
            pacienteNombre: 'Fantasma',
            pacienteEspecie: 'Perro',
          },
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    const pacsDespuesFallo = await runInTenantScope(
      appDb,
      vetTenant.id,
      async (tx) =>
        tx
          .select()
          .from(schema.pacientes)
          .where(eq(schema.pacientes.clienteId, clienteLimite.id)),
    );
    expect(pacsDespuesFallo).toHaveLength(0);

    // Crear 10 pacientes y verificar que el 11mo conserva la cita en notas sin crear paciente ni dar 400
    for (let i = 1; i <= 10; i++) {
      const slot = new Date(inicioBase.getTime() + i * 60 * 60000);
      const res = await runInTenantScope(appDb, vetTenant.id, () =>
        citasService.crearCita(
          {
            clienteId: clienteLimite.id,
            empleadoId: vetEmpleado.id,
            servicioId: vetServicio.id,
            inicioEstimado: slot.toISOString(),
            origen: 'web_publica',
            notas: 'Control',
            pacienteNombre: `Mascota ${i}`,
            pacienteEspecie: 'Perro',
          },
          crypto.randomUUID(),
          true,
        ),
      );
      await runInTenantScope(appDb, vetTenant.id, (tx) =>
        tx
          .update(schema.citas)
          .set({ confirmada: true })
          .where(eq(schema.citas.id, res.cita.id)),
      );
    }

    const resNuevoSobreLimite = await runInTenantScope(
      appDb,
      vetTenant.id,
      () =>
        citasService.crearCita(
          {
            clienteId: clienteLimite.id,
            empleadoId: vetEmpleado.id,
            servicioId: vetServicio.id,
            inicioEstimado: new Date(
              inicioBase.getTime() + 11 * 60 * 60000,
            ).toISOString(),
            origen: 'web_publica',
            notas: 'Control',
            pacienteNombre: 'Mascota 11',
            pacienteEspecie: 'Perro',
          },
          crypto.randomUUID(),
          true,
        ),
    );
    await runInTenantScope(appDb, vetTenant.id, (tx) =>
      tx
        .update(schema.citas)
        .set({ confirmada: true })
        .where(eq(schema.citas.id, resNuevoSobreLimite.cita.id)),
    );

    const resExistenteEnLimite = await runInTenantScope(
      appDb,
      vetTenant.id,
      () =>
        citasService.crearCita(
          {
            clienteId: clienteLimite.id,
            empleadoId: vetEmpleado.id,
            servicioId: vetServicio.id,
            inicioEstimado: new Date(
              inicioBase.getTime() + 12 * 60 * 60000,
            ).toISOString(),
            origen: 'web_publica',
            notas: 'Control',
            pacienteNombre: '\u200BＭａｓｃｏｔａ 1\uFEFF',
            pacienteEspecie: 'Perro',
          },
          crypto.randomUUID(),
          true,
        ),
    );

    expect(Object.keys(resNuevoSobreLimite.cita).sort()).toEqual(
      Object.keys(resExistenteEnLimite.cita).sort(),
    );
    expect(resNuevoSobreLimite.cita.notas).toBe('Control');
    expect(resExistenteEnLimite.cita.notas).toBe('Control');
    expect(resNuevoSobreLimite.cita).not.toHaveProperty('pacienteId');
    expect(resExistenteEnLimite.cita).not.toHaveProperty('pacienteId');

    const [pacsDespuesLimite, citaSobreLimiteDb] = await runInTenantScope(
      appDb,
      vetTenant.id,
      async (tx) => {
        const pacs = await tx
          .select()
          .from(schema.pacientes)
          .where(eq(schema.pacientes.clienteId, clienteLimite.id));
        const [citaDb] = await tx
          .select()
          .from(schema.citas)
          .where(eq(schema.citas.id, resNuevoSobreLimite.cita.id));
        return [pacs, citaDb] as const;
      },
    );
    expect(pacsDespuesLimite).toHaveLength(10);
    expect(citaSobreLimiteDb.pacienteId).toBeNull();
    expect(citaSobreLimiteDb.notas).toContain('Mascota 11');
  });

  it('citas grupales en veterinaria crean/asocian pacientes en la misma transacción; clínica médica y barbería mantienen sus reglas', async () => {
    const clienteGrupo = await crearClienteFixture(vetTenant.id);
    const t1 = diaPanamaEnHora(6, 9);
    const t2 = new Date(t1.getTime() + 45 * 60000);

    const grupo = await runInTenantScope(appDb, vetTenant.id, () =>
      citasService.crearCitasGrupales(
        {
          citas: [
            {
              clienteId: clienteGrupo.id,
              empleadoId: vetEmpleado.id,
              servicioId: vetServicio.id,
              inicioEstimado: t1.toISOString(),
              origen: 'web_publica',
              notas: 'Consulta Luna',
              pacienteNombre: 'Luna',
              pacienteEspecie: 'Gato',
            },
            {
              clienteId: clienteGrupo.id,
              empleadoId: vetEmpleado.id,
              servicioId: vetServicio.id,
              inicioEstimado: t2.toISOString(),
              origen: 'web_publica',
              notas: 'Consulta Sol',
              pacienteNombre: 'Sol',
              pacienteEspecie: 'Perro',
            },
          ],
        },
        crypto.randomUUID(),
        true,
      ),
    );
    expect(grupo.citas).toHaveLength(2);
    expect(grupo.citas[0]).not.toHaveProperty('pacienteId');
    expect(grupo.citas[0]).not.toHaveProperty('clienteId');

    const pacsGrupo = await runInTenantScope(appDb, vetTenant.id, (tx) =>
      tx
        .select()
        .from(schema.pacientes)
        .where(eq(schema.pacientes.clienteId, clienteGrupo.id)),
    );
    expect(pacsGrupo.map((p) => p.nombre).sort()).toEqual(['Luna', 'Sol']);

    // Clínica médica: opcional (sin pacienteNombre vs con pacienteNombre)
    const inicioClinica = diaPanamaEnHora(7, 9);
    const resPropia = await runInTenantScope(appDb, clinicaTenant.id, () =>
      citasService.crearCita(
        {
          clienteId: clinicaCliente.id,
          empleadoId: clinicaEmpleado.id,
          servicioId: clinicaServicio.id,
          inicioEstimado: inicioClinica.toISOString(),
          origen: 'web_publica',
          notas: 'Chequeo general',
        },
        crypto.randomUUID(),
        true,
      ),
    );
    await runInTenantScope(appDb, clinicaTenant.id, (tx) =>
      tx
        .update(schema.citas)
        .set({ confirmada: true })
        .where(eq(schema.citas.id, resPropia.cita.id)),
    );
    const resTercero = await runInTenantScope(appDb, clinicaTenant.id, () =>
      citasService.crearCita(
        {
          clienteId: clinicaCliente.id,
          empleadoId: clinicaEmpleado.id,
          servicioId: clinicaServicio.id,
          inicioEstimado: new Date(
            inicioClinica.getTime() + 60 * 60000,
          ).toISOString(),
          origen: 'web_publica',
          notas: 'Cita para mi madre',
          pacienteNombre: 'Rosa Vargas',
        },
        crypto.randomUUID(),
        true,
      ),
    );
    const pacsClinica = await runInTenantScope(appDb, clinicaTenant.id, (tx) =>
      tx
        .select()
        .from(schema.pacientes)
        .where(
          and(
            eq(schema.pacientes.tenantId, clinicaTenant.id),
            eq(schema.pacientes.clienteId, clinicaCliente.id),
          ),
        ),
    );
    expect(pacsClinica).toHaveLength(1);
    expect(pacsClinica[0].nombre).toBe('Rosa Vargas');
    expect(resTercero.isExisting).toBe(false);

    // Barbería: rechaza pacienteNombre
    await expect(
      runInTenantScope(appDb, barbTenant.id, () =>
        citasService.crearCita(
          {
            clienteId: barbCliente.id,
            empleadoId: barbEmpleado.id,
            servicioId: barbServicio.id,
            inicioEstimado: inicioClinica.toISOString(),
            origen: 'web_publica',
            pacienteNombre: 'Intruso',
          },
          crypto.randomUUID(),
          true,
        ),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('cambiarEstado, cancelarPorCliente y confirmarCita rechazan con 400 una cita ya completada/cobrada', async () => {
    const futuro = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);
    const citaCompletada = await crearCitaFixture(
      barbTenant.id,
      barbEmpleado.id,
      {
        clienteId: barbCliente.id,
        servicioId: barbServicio.id,
        estado: 'completada',
        confirmada: true,
        tokenCliente: 'tok-completada',
        tokenExpiraEn: futuro,
      },
    );

    await expect(
      runInTenantScope(appDb, barbTenant.id, () =>
        citasService.cambiarEstado(citaCompletada.id, 'cancelada', {
          userId: barbEmpleado.id,
          rol: 'admin',
          tenantId: barbTenant.id,
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      runInTenantScope(appDb, barbTenant.id, () =>
        citasService.cancelarPorCliente(citaCompletada.id, {
          userId: barbEmpleado.id,
          rol: 'empleado',
          tenantId: barbTenant.id,
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      citasService.confirmarCita(citaCompletada.id, 'tok-completada'),
    ).rejects.toThrow(BadRequestException);

    const [citaEnDb] = await runInTenantScope(appDb, barbTenant.id, (tx) =>
      tx
        .select({ estado: schema.citas.estado })
        .from(schema.citas)
        .where(eq(schema.citas.id, citaCompletada.id)),
    );
    expect(citaEnDb.estado).toBe('completada');
  });

  it('cambiarEstado con ausente_strike es idempotente y no duplica strikes ni inasistencias (secuencial y concurrente)', async () => {
    const clienteStrike = await crearClienteFixture(barbTenant.id);
    const citaStrike = await crearCitaFixture(barbTenant.id, barbEmpleado.id, {
      clienteId: clienteStrike.id,
      servicioId: barbServicio.id,
      estado: 'programada',
    });

    await Promise.all([
      runInTenantScope(appDb, barbTenant.id, () =>
        citasService.cambiarEstado(citaStrike.id, 'ausente_strike', {
          userId: barbEmpleado.id,
          rol: 'admin',
          tenantId: barbTenant.id,
        }),
      ),
      runInTenantScope(appDb, barbTenant.id, () =>
        citasService.cambiarEstado(citaStrike.id, 'ausente_strike', {
          userId: barbEmpleado.id,
          rol: 'admin',
          tenantId: barbTenant.id,
        }),
      ),
    ]);

    // Reaplicación secuencial adicional
    await runInTenantScope(appDb, barbTenant.id, () =>
      citasService.cambiarEstado(citaStrike.id, 'ausente_strike', {
        userId: barbEmpleado.id,
        rol: 'admin',
        tenantId: barbTenant.id,
      }),
    );

    const [clienteActualizado, historial] = await runInTenantScope(
      appDb,
      barbTenant.id,
      async (tx) => {
        const [cli] = await tx
          .select({ ausenciasStrikes: schema.clientes.ausenciasStrikes })
          .from(schema.clientes)
          .where(eq(schema.clientes.id, clienteStrike.id));
        const rows = await tx
          .select()
          .from(schema.inasistencias)
          .where(eq(schema.inasistencias.citaId, citaStrike.id));
        return [cli, rows] as const;
      },
    );

    expect(clienteActualizado.ausenciasStrikes).toBe(1);
    expect(historial).toHaveLength(1);
  });
});
