import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { AuditService } from '../../src/audit/audit.service';
import { UsuariosService } from '../../src/usuarios/usuarios.service';
import { TenantsService } from '../../src/tenants/tenants.service';
import { crearJpeg } from '../helpers/jpeg-fixture';
import { crearPng } from '../helpers/png-fixture';
import {
  appDb,
  closeTestDb,
  crearTenantFixture,
  crearEmpleadoFixture,
  runInTenantScope,
  superDb,
} from './setup/test-db';

describe('Logo del negocio (integración)', () => {
  const usuarios = new UsuariosService(appDb, new AuditService(appDb));
  const tenants = new TenantsService(appDb);

  let a: typeof schema.barberias.$inferSelect;
  let b: typeof schema.barberias.$inferSelect;
  let adminA: typeof schema.usuarios.$inferSelect;
  let adminB: typeof schema.usuarios.$inferSelect;

  beforeAll(async () => {
    a = await crearTenantFixture({
      nombreComercial: 'Logo A',
      logoUrl: 'https://externo.example/a.png',
    });
    b = await crearTenantFixture({ nombreComercial: 'Logo B' });
    adminA = await crearEmpleadoFixture(a.id, { rol: 'admin' });
    adminB = await crearEmpleadoFixture(b.id, { rol: 'admin' });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('guarda, sirve por slug, reemplaza y quita; el archivo pisa el enlace externo', async () => {
    const subido = await runInTenantScope(appDb, a.id, () =>
      usuarios.guardarLogo(a.id, adminA.id, crearPng({ bloquesExtra: true })),
    );
    expect(subido.logoArchivoUrl).toMatch(
      new RegExp(`^/tenants/publico/${a.slug}/logo\\?v=\\d+$`),
    );

    const [fila] = await superDb
      .select()
      .from(schema.barberiasLogos)
      .where(eq(schema.barberiasLogos.tenantId, a.id));
    expect(fila.tipo).toBe('image/png');
    expect(fila.imagen.includes(Buffer.from('autor-privado'))).toBe(false);

    const publico = await tenants.findPublicBySlug(a.slug);
    expect(publico.logoUrl).toBe(subido.logoArchivoUrl);

    const servido = await tenants.obtenerLogoPublico(a.slug);
    expect(servido?.tipo).toBe('image/png');
    expect(servido?.imagen.equals(fila.imagen)).toBe(true);

    await runInTenantScope(appDb, a.id, () =>
      usuarios.guardarLogo(a.id, adminA.id, crearJpeg()),
    );
    expect((await tenants.obtenerLogoPublico(a.slug))?.tipo).toBe('image/jpeg');

    const identidad = await runInTenantScope(appDb, a.id, () =>
      usuarios.obtenerIdentidad(a.id),
    );
    expect(identidad.logoUrl).toBe('https://externo.example/a.png');
    expect(identidad.logoArchivoUrl).not.toBeNull();

    await runInTenantScope(appDb, a.id, () =>
      usuarios.quitarLogo(a.id, adminA.id),
    );
    await expect(tenants.obtenerLogoPublico(a.slug)).resolves.toBeNull();
    const sin = await tenants.findPublicBySlug(a.slug);
    expect(sin.logoUrl).toBe('https://externo.example/a.png');
  });

  it('aislamiento: cada slug sirve solo su logo y RLS oculta el de otro negocio', async () => {
    const pngA = crearPng({ relleno: 10 });
    const jpgB = crearJpeg({ relleno: 20 });
    await runInTenantScope(appDb, a.id, () =>
      usuarios.guardarLogo(a.id, adminA.id, pngA),
    );
    await runInTenantScope(appDb, b.id, () =>
      usuarios.guardarLogo(b.id, adminB.id, jpgB),
    );

    const logoA = await tenants.obtenerLogoPublico(a.slug);
    const logoB = await tenants.obtenerLogoPublico(b.slug);
    expect(logoA?.tipo).toBe('image/png');
    expect(logoB?.tipo).toBe('image/jpeg');
    expect(logoA?.imagen.equals(logoB!.imagen)).toBe(false);
    await expect(
      tenants.obtenerLogoPublico('slug-que-no-existe'),
    ).resolves.toBeNull();

    // Bajo el contexto de B no se ve ninguna fila de A.
    const visto = await runInTenantScope(appDb, b.id, (tx) =>
      tx.select().from(schema.barberiasLogos),
    );
    expect(visto.map((f) => f.tenantId)).toEqual([b.id]);

    // Quitar bajo B no toca el logo de A.
    await runInTenantScope(appDb, b.id, () =>
      usuarios.quitarLogo(b.id, adminB.id),
    );
    expect(await tenants.obtenerLogoPublico(a.slug)).not.toBeNull();

    // RLS rechaza escribir una fila de A desde el contexto de B.
    let err: unknown;
    try {
      await runInTenantScope(appDb, b.id, (tx) =>
        tx
          .insert(schema.barberiasLogos)
          .values({ tenantId: a.id, imagen: crearJpeg(), tipo: 'image/jpeg' })
          .onConflictDoUpdate({
            target: schema.barberiasLogos.tenantId,
            set: { imagen: crearJpeg() },
          }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
  });

  it('la función pública sirve el logo igual que el perfil público, sin importar el estado', async () => {
    const [susp] = await superDb
      .update(schema.barberias)
      .set({ estado: 'suspendido_pago' })
      .where(eq(schema.barberias.id, a.id))
      .returning();
    try {
      expect(susp.estado).not.toBe('activo');
      await expect(tenants.obtenerLogoPublico(a.slug)).resolves.not.toBeNull();
    } finally {
      await superDb
        .update(schema.barberias)
        .set({ estado: 'activo' })
        .where(eq(schema.barberias.id, a.id));
    }
  });

  it('rechaza SVG y la base impone los CHECK de tamaño y tipo', async () => {
    await expect(
      runInTenantScope(appDb, a.id, () =>
        usuarios.guardarLogo(
          a.id,
          adminA.id,
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        ),
      ),
    ).rejects.toThrow(BadRequestException);

    for (const valores of [
      { imagen: Buffer.alloc(307201, 1), tipo: 'image/png' },
      { imagen: crearPng(), tipo: 'image/svg+xml' },
    ]) {
      let err: any;
      try {
        await runInTenantScope(appDb, a.id, (tx) =>
          tx
            .insert(schema.barberiasLogos)
            .values({ tenantId: a.id, ...valores })
            .onConflictDoUpdate({
              target: schema.barberiasLogos.tenantId,
              set: valores,
            }),
        );
      } catch (e) {
        err = e;
      }
      expect(err).toBeDefined();
      expect(err.cause?.message ?? err.message).toMatch(/check|violates/i);
    }
  });
});
