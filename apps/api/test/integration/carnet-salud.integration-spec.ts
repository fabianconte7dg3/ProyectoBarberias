import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { PacientesService } from '../../src/pacientes/pacientes.service';
import { RegistrosSaludService } from '../../src/registros-salud/registros-salud.service';
import { formatFechaPanama } from '../../src/common/utils/panama-time.util';
import { sumarDiasFecha } from '../../src/registros-salud/carnet-salud.utils';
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

describe('Carnet de salud veterinario (integración)', () => {
  const pacientesService = new PacientesService();
  const registrosSaludService = new RegistrosSaludService(appDb);

  let vetA: typeof schema.barberias.$inferSelect;
  let vetAEmp1: typeof schema.usuarios.$inferSelect;
  let vetAEmp2: typeof schema.usuarios.$inferSelect;
  let vetAServicio: typeof schema.servicios.$inferSelect;
  let vetACliente: typeof schema.clientes.$inferSelect;

  let vetB: typeof schema.barberias.$inferSelect;
  let vetBEmp: typeof schema.usuarios.$inferSelect;
  let vetBCliente: typeof schema.clientes.$inferSelect;

  let barbTenant: typeof schema.barberias.$inferSelect;
  let barbEmp: typeof schema.usuarios.$inferSelect;

  beforeAll(async () => {
    vetA = await crearTenantFixture({
      nombreComercial: 'Vet Alfa',
      industria: 'veterinaria',
      telefonoNegocio: '+5072001111',
    });
    vetAEmp1 = await crearEmpleadoFixture(vetA.id, {
      nombreCompleto: 'Dra. Sofía',
    });
    vetAEmp2 = await crearEmpleadoFixture(vetA.id, {
      nombreCompleto: 'Dr. Mateo',
    });
    vetAServicio = await crearServicioFixture(vetA.id);
    vetACliente = await crearClienteFixture(vetA.id, {
      nombreCompleto: 'Laura Dueña',
      telefonoWhatsapp: '+50761112222',
    });

    vetB = await crearTenantFixture({
      nombreComercial: 'Vet Beta',
      industria: 'veterinaria',
    });
    vetBEmp = await crearEmpleadoFixture(vetB.id, {
      nombreCompleto: 'Dr. Beta',
    });
    vetBCliente = await crearClienteFixture(vetB.id, {
      nombreCompleto: 'Pedro Beta',
      telefonoWhatsapp: '+50769998888',
    });

    barbTenant = await crearTenantFixture({
      nombreComercial: 'Barbería Gamma',
      industria: 'barberia',
    });
    barbEmp = await crearEmpleadoFixture(barbTenant.id);
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('aislamiento entre negocios (RLS, permisos app_user y servicios)', async () => {
    const hoy = formatFechaPanama(new Date());

    const pacienteA = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Toby A',
        camposPersonalizados: { especie: 'Perro', peso_kg: 10 },
      }),
    );

    const registroA = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        pacienteA.id,
        {
          tipo: 'vacuna',
          fecha: hoy,
          nombre: 'Rabia',
          proximaDosis: sumarDiasFecha(hoy, 15),
        },
        { userId: vetAEmp1.id, rol: 'empleado' },
      ),
    );

    // 1. Vet B no ve registros_salud de Vet A ni por ID exacto
    const vistoPorB = await runInTenantScope(appDb, vetB.id, (tx) =>
      tx
        .select()
        .from(schema.registrosSalud)
        .where(eq(schema.registrosSalud.id, registroA.id)),
    );
    expect(vistoPorB).toHaveLength(0);

    // 2. Sin tenant activo devuelve 0 filas
    const sinTenant = await appDb.select().from(schema.registrosSalud);
    expect(sinTenant).toHaveLength(0);

    // 3. WITH CHECK bloquea INSERT cruzado de Vet B hacia Vet A
    let errInsert: any;
    try {
      await runInTenantScope(appDb, vetB.id, (tx) =>
        tx.insert(schema.registrosSalud).values({
          tenantId: vetA.id,
          pacienteId: pacienteA.id,
          tipo: 'control',
          fecha: hoy,
          pesoLb: '10.00',
          empleadoId: vetBEmp.id,
        }),
      );
    } catch (err) {
      errInsert = err;
    }
    expect(errInsert).toBeDefined();
    expect(errInsert.cause?.message ?? errInsert.message).toMatch(
      /row-level security/i,
    );

    // 4. app_user no tiene DELETE ni UPDATE sobre columnas clínicas en registros_salud
    let errDelete: any;
    try {
      await runInTenantScope(appDb, vetA.id, (tx) =>
        tx
          .delete(schema.registrosSalud)
          .where(eq(schema.registrosSalud.id, registroA.id)),
      );
    } catch (err) {
      errDelete = err;
    }
    expect(errDelete).toBeDefined();
    expect(errDelete.cause?.message ?? errDelete.message).toMatch(
      /permission denied/i,
    );

    let errUpdateNombre: any;
    try {
      await runInTenantScope(appDb, vetA.id, (tx) =>
        tx
          .update(schema.registrosSalud)
          .set({ nombre: 'Alterado' })
          .where(eq(schema.registrosSalud.id, registroA.id)),
      );
    } catch (err) {
      errUpdateNombre = err;
    }
    expect(errUpdateNombre).toBeDefined();
    expect(errUpdateNombre.cause?.message ?? errUpdateNombre.message).toMatch(
      /permission denied/i,
    );

    // 5. Servicios de Vet B no acceden al paciente ni registros de Vet A
    await expect(
      runInTenantScope(appDb, vetB.id, () =>
        pacientesService.obtenerFicha(pacienteA.id),
      ),
    ).rejects.toThrow(NotFoundException);

    await expect(
      runInTenantScope(appDb, vetB.id, () =>
        registrosSaludService.anularRegistro(registroA.id, {
          userId: vetBEmp.id,
          rol: 'admin',
        }),
      ),
    ).rejects.toThrow(NotFoundException);

    const proximasB = await runInTenantScope(appDb, vetB.id, () =>
      registrosSaludService.obtenerProximas(30),
    );
    expect(proximasB.some((p) => p.pacienteId === pacienteA.id)).toBe(false);

    // 6. Negocio no veterinaria (barberia) recibe 403 en todos los endpoints
    await expect(
      runInTenantScope(appDb, barbTenant.id, () =>
        pacientesService.buscarVeterinaria({}),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      runInTenantScope(appDb, barbTenant.id, () =>
        registrosSaludService.obtenerProximas(30),
      ),
    ).rejects.toThrow(ForbiddenException);

    // Confirmar que vetBCliente y barbEmp siguen válidos y aislados
    expect(vetBCliente.tenantId).toBe(vetB.id);
    expect(barbEmp.tenantId).toBe(barbTenant.id);
  });

  it('búsqueda escapando % y _, ficha merge sin perder claves, próximas dosis y carnet público', async () => {
    const hoy = formatFechaPanama(new Date());
    const ayer = sumarDiasFecha(hoy, -1);
    const en5Dias = sumarDiasFecha(hoy, 5);
    const en60Dias = sumarDiasFecha(hoy, 60);

    // Crear pacientes en Vet A
    const pacEspecial = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Max_50%',
        camposPersonalizados: {
          especie: 'Perro',
          raza: 'Boxer',
          peso_kg: 22,
          clave_legada: 'mantener',
        },
      }),
    );

    const pacNormal = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'MaxX500',
        camposPersonalizados: { especie: 'Gato' },
      }),
    );

    // Búsqueda escapando % y _
    const busquedaEspecial = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.buscarVeterinaria({ q: '_50%' }),
    );
    expect(busquedaEspecial.total).toBe(1);
    expect(busquedaEspecial.items[0].id).toBe(pacEspecial.id);
    expect(busquedaEspecial.items[0].ultimaVisita).toBeNull();

    // Crear cita completada en pacNormal para verificar ultimaVisita desde cita
    await crearCitaFixture(vetA.id, vetAEmp1.id, {
      clienteId: vetACliente.id,
      servicioId: vetAServicio.id,
      pacienteId: pacNormal.id,
      inicioEstimado: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      finEstimado: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 + 30 * 60000),
      estado: 'completada',
    });

    const busquedaNormal = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.buscarVeterinaria({ q: 'MaxX500' }),
    );
    expect(busquedaNormal.items[0].ultimaVisita).toBe(
      formatFechaPanama(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)),
    );

    // Actualizar ficha: merge conservando clave_legada y peso_kg en DB, borrando raza con ''
    const fichaActualizada = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.actualizarFicha(pacEspecial.id, {
        raza: '',
        sexo: 'macho',
        alergias: 'Ninguna',
        observaciones: 'Nota privada interna',
      }),
    );
    expect(fichaActualizada.paciente.raza).toBeNull();
    expect(fichaActualizada.paciente.sexo).toBe('macho');
    expect(
      (fichaActualizada.paciente as Record<string, unknown>).peso_kg,
    ).toBeUndefined();

    const [pacEnDb] = await superDb
      .select()
      .from(schema.pacientes)
      .where(eq(schema.pacientes.id, pacEspecial.id));
    expect(pacEnDb.camposPersonalizados).toMatchObject({
      especie: 'Perro',
      peso_kg: 22,
      clave_legada: 'mantener',
      sexo: 'macho',
      alergias: 'Ninguna',
      observaciones: 'Nota privada interna',
    });

    // Registros de salud + regla de próximas dosis en DB real:
    // 1) Rabia vencida + refuerzo posterior con proximaDosis en 60 días -> NO debe salir en próximas(30)
    await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        pacEspecial.id,
        {
          tipo: 'vacuna',
          fecha: sumarDiasFecha(hoy, -365),
          nombre: 'Rabia',
          proximaDosis: ayer,
        },
        { userId: vetAEmp1.id, rol: 'empleado' },
      ),
    );
    await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        pacEspecial.id,
        {
          tipo: 'vacuna',
          fecha: hoy,
          nombre: '  rábia ',
          proximaDosis: en60Dias,
          externo: true,
        },
        { userId: vetAEmp2.id, rol: 'empleado' },
      ),
    );

    // 2) Séxtuple con proximaDosis en 5 días + otro registro anulado -> el no anulado prevalece y sale
    const regSextuple = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        pacEspecial.id,
        {
          tipo: 'vacuna',
          fecha: sumarDiasFecha(hoy, -20),
          nombre: 'Séxtuple',
          lote: 'LOT-01',
          proximaDosis: en5Dias,
          notas: 'Nota privada registro',
        },
        { userId: vetAEmp1.id, rol: 'empleado' },
      ),
    );

    const regAnulado = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.crearRegistro(
        pacEspecial.id,
        {
          tipo: 'vacuna',
          fecha: hoy,
          nombre: 'Séxtuple',
          proximaDosis: en60Dias,
        },
        { userId: vetAEmp1.id, rol: 'empleado' },
      ),
    );
    // Anulación por otro empleado falla; por autor funciona e idempotente
    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        registrosSaludService.anularRegistro(regAnulado.id, {
          userId: vetAEmp2.id,
          rol: 'empleado',
        }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.anularRegistro(regAnulado.id, {
        userId: vetAEmp1.id,
        rol: 'empleado',
      }),
    );

    // Marcar aviso en regSextuple
    const avisado = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.marcarAviso(regSextuple.id),
    );
    expect(avisado.avisoEnviadoAt).toBeTruthy();

    const proximas = await runInTenantScope(appDb, vetA.id, () =>
      registrosSaludService.obtenerProximas(30),
    );
    const dePacEspecial = proximas.filter(
      (p) => p.pacienteId === pacEspecial.id,
    );
    expect(dePacEspecial).toHaveLength(1);
    expect(dePacEspecial[0]).toMatchObject({
      registroId: regSextuple.id,
      nombre: 'Séxtuple',
      proximaDosis: en5Dias,
      vencida: false,
    });

    // Enlace público de carnet: generar, reutilizar, consultar público, regenerar, revocar
    const { token: token1 } = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.generarCarnetEnlace(pacEspecial.id, false),
    );
    const { token: token1Bis } = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.generarCarnetEnlace(pacEspecial.id, false),
    );
    expect(token1Bis).toBe(token1);

    const publico = await registrosSaludService.obtenerCarnetPublico(
      vetA.slug,
      token1,
    );
    expect(publico.negocio).toEqual({
      nombre: 'Vet Alfa',
      telefono: '+5072001111',
    });
    expect(publico.mascota.nombre).toBe('Max_50%');
    // 3 registros no anulados (Rabia vieja, rábia externa, Séxtuple); el anulado no aparece
    expect(publico.registros).toHaveLength(3);
    const externoItem = publico.registros.find((r) => r.externo);
    const internoItem = publico.registros.find(
      (r) => !r.externo && r.nombre === 'Séxtuple',
    );
    expect(externoItem?.profesional).toBeNull();
    expect(internoItem?.profesional).toBe('Dra. Sofía');

    const serializedPublic = JSON.stringify(publico);
    expect(serializedPublic).not.toContain(pacEspecial.id);
    expect(serializedPublic).not.toContain('Laura Dueña');
    expect(serializedPublic).not.toContain('Nota privada');
    expect(serializedPublic).not.toContain('Ninguna');

    // Regenerar invalida token1 y activa token2
    const { token: token2 } = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.generarCarnetEnlace(pacEspecial.id, true),
    );
    expect(token2).not.toBe(token1);

    await expect(
      registrosSaludService.obtenerCarnetPublico(vetA.slug, token1),
    ).rejects.toThrow(NotFoundException);

    const publico2 = await registrosSaludService.obtenerCarnetPublico(
      vetA.slug,
      token2,
    );
    expect(publico2.mascota.nombre).toBe('Max_50%');

    // Revocar invalida token2
    await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.revocarCarnetEnlace(pacEspecial.id),
    );
    await expect(
      registrosSaludService.obtenerCarnetPublico(vetA.slug, token2),
    ).rejects.toThrow(NotFoundException);

    // create/findAllByCliente/findOne/update nunca devuelven carnetToken
    const pacConToken = await runInTenantScope(appDb, vetA.id, async () => {
      await pacientesService.generarCarnetEnlace(pacNormal.id, false);
      return pacientesService.findOne(pacNormal.id);
    });
    expect(
      (pacConToken as Record<string, unknown>).carnetToken,
    ).toBeUndefined();
    const listaCliente = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.findAllByCliente(vetACliente.id),
    );
    for (const item of listaCliente) {
      expect((item as Record<string, unknown>).carnetToken).toBeUndefined();
    }

    // Mascota inactiva: generarCarnetEnlace y crearRegistro rechazan con 400
    const pacInactiva = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.create({
        clienteId: vetACliente.id,
        nombre: 'Inactiva',
      }),
    );
    const pacInactivaActualizada = await runInTenantScope(appDb, vetA.id, () =>
      pacientesService.update(pacInactiva.id, { activo: false }),
    );
    expect(
      (pacInactivaActualizada as Record<string, unknown>).carnetToken,
    ).toBeUndefined();

    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        pacientesService.generarCarnetEnlace(pacInactiva.id, false),
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        registrosSaludService.crearRegistro(
          pacInactiva.id,
          { tipo: 'control', fecha: hoy, pesoLb: 10 },
          { userId: vetAEmp1.id, rol: 'admin' },
        ),
      ),
    ).rejects.toThrow(BadRequestException);

    // Control rechaza proximaDosis, lote y fechaCaducidad
    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        registrosSaludService.crearRegistro(
          pacNormal.id,
          {
            tipo: 'control',
            fecha: hoy,
            pesoLb: 10,
            lote: 'L-NO',
          },
          { userId: vetAEmp1.id, rol: 'admin' },
        ),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
