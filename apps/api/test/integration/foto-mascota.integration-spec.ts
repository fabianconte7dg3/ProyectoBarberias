import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { PacientesService } from '../../src/pacientes/pacientes.service';
import { RegistrosSaludService } from '../../src/registros-salud/registros-salud.service';
import { crearJpeg } from '../helpers/jpeg-fixture';
import {
  appDb,
  closeTestDb,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearTenantFixture,
  runInTenantScope,
  superDb,
} from './setup/test-db';

describe('Foto de mascota (integración)', () => {
  const pacientes = new PacientesService();
  const registros = new RegistrosSaludService(appDb);

  let vetA: typeof schema.barberias.$inferSelect;
  let vetB: typeof schema.barberias.$inferSelect;
  let barb: typeof schema.barberias.$inferSelect;
  let empA: typeof schema.usuarios.$inferSelect;
  let pacienteA: { id: string };
  let token: string;

  beforeAll(async () => {
    vetA = await crearTenantFixture({
      nombreComercial: 'Vet Foto A',
      industria: 'veterinaria',
    });
    vetB = await crearTenantFixture({
      nombreComercial: 'Vet Foto B',
      industria: 'veterinaria',
    });
    barb = await crearTenantFixture({
      nombreComercial: 'Barb Foto',
      industria: 'barberia',
    });
    empA = await crearEmpleadoFixture(vetA.id);
    const clienteA = await crearClienteFixture(vetA.id);
    pacienteA = await runInTenantScope(appDb, vetA.id, () =>
      pacientes.create({ clienteId: clienteA.id, nombre: 'Luna' }),
    );
    const t = await runInTenantScope(appDb, vetA.id, () =>
      pacientes.generarCarnetEnlace(pacienteA.id),
    );
    token = t.token;
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('guarda sin metadatos, la sirve, la reemplaza y la quita', async () => {
    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.guardarFoto(
        pacienteA.id,
        crearJpeg({ metadatos: true }),
        empA.id,
      ),
    );
    const [fila] = await superDb
      .select()
      .from(schema.pacientesFotos)
      .where(eq(schema.pacientesFotos.pacienteId, pacienteA.id));
    expect(fila.imagen.includes(Buffer.from('GPSLatitude'))).toBe(false);

    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.guardarFoto(pacienteA.id, crearJpeg({ relleno: 50 }), empA.id),
    );
    const img = await runInTenantScope(appDb, vetA.id, () =>
      pacientes.obtenerFoto(pacienteA.id),
    );
    expect(img?.length).toBeGreaterThan(0);

    const ficha = await runInTenantScope(appDb, vetA.id, () =>
      pacientes.obtenerFicha(pacienteA.id),
    );
    expect(ficha.paciente.tieneFoto).toBe(true);
    const busq = await runInTenantScope(appDb, vetA.id, () =>
      pacientes.buscarVeterinaria({}),
    );
    expect(busq.items.find((i) => i.id === pacienteA.id)?.tieneFoto).toBe(true);

    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.quitarFoto(pacienteA.id),
    );
    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        pacientes.obtenerFoto(pacienteA.id),
      ),
    ).resolves.toBeNull();
  });

  it('aislamiento: otro negocio no puede ver, subir ni quitar; RLS bloquea cruce', async () => {
    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.guardarFoto(pacienteA.id, crearJpeg(), empA.id),
    );
    const ops: Array<() => Promise<unknown>> = [
      () => pacientes.obtenerFoto(pacienteA.id),
      () => pacientes.guardarFoto(pacienteA.id, crearJpeg(), empA.id),
      () => pacientes.quitarFoto(pacienteA.id),
    ];
    for (const op of ops) {
      await expect(runInTenantScope(appDb, vetB.id, op)).rejects.toThrow(
        NotFoundException,
      );
    }
    const visto = await runInTenantScope(appDb, vetB.id, (tx) =>
      tx
        .select()
        .from(schema.pacientesFotos)
        .where(eq(schema.pacientesFotos.pacienteId, pacienteA.id)),
    );
    expect(visto).toHaveLength(0);
    let err: any;
    try {
      await runInTenantScope(appDb, vetB.id, (tx) =>
        tx.insert(schema.pacientesFotos).values({
          pacienteId: pacienteA.id,
          tenantId: vetA.id,
          imagen: crearJpeg(),
        }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
  });

  it('negocio no veterinaria recibe 403', async () => {
    await expect(
      runInTenantScope(appDb, barb.id, () =>
        pacientes.obtenerFoto(pacienteA.id),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('el CHECK de la tabla rechaza imágenes de más de 300 KB', async () => {
    let err: any;
    try {
      await runInTenantScope(appDb, vetA.id, (tx) =>
        tx
          .insert(schema.pacientesFotos)
          .values({
            pacienteId: pacienteA.id,
            tenantId: vetA.id,
            imagen: Buffer.alloc(307201, 1),
          })
          .onConflictDoUpdate({
            target: schema.pacientesFotos.pacienteId,
            set: { imagen: Buffer.alloc(307201, 1) },
          }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.cause?.message ?? err.message).toMatch(/check|violates/i);
  });

  it('endpoint público: sirve la foto con el token y 404 uniforme en los demás casos', async () => {
    const ok = await registros.obtenerFotoCarnetPublico(vetA.slug, token);
    expect(ok.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

    const carnet = await registros.obtenerCarnetPublico(vetA.slug, token);
    expect(carnet.mascota.tieneFoto).toBe(true);

    const tokenOtro = 'x'.repeat(43);
    const casos = [
      () => registros.obtenerFotoCarnetPublico(vetA.slug, tokenOtro),
      () => registros.obtenerFotoCarnetPublico(vetB.slug, token), // token de otro negocio
      () => registros.obtenerFotoCarnetPublico('slug-inexistente', token),
      () => registros.obtenerFotoCarnetPublico(vetA.slug, 'corto'),
    ];
    const mensajes: string[] = [];
    for (const c of casos) {
      try {
        await c();
        throw new Error('debió fallar');
      } catch (e) {
        expect(e).toBeInstanceOf(NotFoundException);
        mensajes.push((e as Error).message);
      }
    }
    expect(new Set(mensajes).size).toBe(1);

    // sin foto -> 404 igual
    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.quitarFoto(pacienteA.id),
    );
    await expect(
      registros.obtenerFotoCarnetPublico(vetA.slug, token),
    ).rejects.toThrow(NotFoundException);
    // mascota inactiva -> 404 y no se puede modificar
    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.guardarFoto(pacienteA.id, crearJpeg(), empA.id),
    );
    await runInTenantScope(appDb, vetA.id, () =>
      pacientes.update(pacienteA.id, { activo: false }),
    );
    await expect(
      registros.obtenerFotoCarnetPublico(vetA.slug, token),
    ).rejects.toThrow(NotFoundException);
    await expect(
      runInTenantScope(appDb, vetA.id, () =>
        pacientes.guardarFoto(pacienteA.id, crearJpeg(), empA.id),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
