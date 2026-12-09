import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import { sql, eq, and } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DRIZZLE_POOL_DB } from './../src/database/tenant/database.constants';
import { runInTenantScope } from './../src/database/tenant/tenant.utils';
import * as schema from './../src/database/schema';
import { usuarioConRol } from './helpers/usuario-con-rol';

describe('Carnet de Salud (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let db: NodePgDatabase<typeof schema>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();

    jwtService = moduleFixture.get(JwtService);
    db = moduleFixture.get(DRIZZLE_POOL_DB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('rutas privadas de carnet de salud exigen autenticación JWT (401)', async () => {
    await request(app.getHttpServer()).get('/pacientes/buscar').expect(401);
    await request(app.getHttpServer())
      .get('/registros-salud/proximas')
      .expect(401);
  });

  it('GET /carnet/publico/:slug/:token devuelve 404 uniforme con Cache-Control: no-store y header throttle 30/min', async () => {
    const resTokenInvalido = await request(app.getHttpServer())
      .get('/carnet/publico/cualquier-slug/token-corto')
      .expect(404);

    expect(resTokenInvalido.headers['cache-control']).toBe('no-store');
    expect(resTokenInvalido.headers['x-ratelimit-limit']).toBe('30');

    const tokenFormatoValido = 'abcdefghijklmnopqrstuvwxyzABCDEF0123456789_';
    const resSlugInexistente = await request(app.getHttpServer())
      .get(`/carnet/publico/slug-que-no-existe-e2e/${tokenFormatoValido}`)
      .expect(404);

    expect(resSlugInexistente.headers['cache-control']).toBe('no-store');
    expect(resSlugInexistente.body?.message).toBe(
      resTokenInvalido.body?.message,
    );
  });

  it('aislamiento entre negocios y orden de rutas /pacientes/buscar vs /pacientes/:id', async () => {
    const tenantsRes = await db.execute<{
      id: string;
      slug: string;
      estado_barberia: string;
      bloqueado_por_plataforma: boolean;
    }>(
      sql`SELECT id, slug, estado_barberia, bloqueado_por_plataforma FROM get_all_tenants_summary() WHERE estado_barberia = 'activo' AND bloqueado_por_plataforma = false`,
    );

    const detalles: Array<{
      id: string;
      slug: string;
      industria: string;
      adminId: string;
      pacienteId?: string;
    }> = [];

    for (const t of tenantsRes.rows) {
      const info = await runInTenantScope(db, t.id, async (tx) => {
        const [barberia] = await tx
          .select({ industria: schema.barberias.industria })
          .from(schema.barberias)
          .where(eq(schema.barberias.id, t.id))
          .limit(1);
        const [admin] = await tx
          .select({ id: schema.usuarios.id })
          .from(schema.usuarios)
          .where(
            and(
              eq(schema.usuarios.tenantId, t.id),
              eq(schema.usuarios.activo, true),
            ),
          )
          .limit(1);
        const [paciente] = await tx
          .select({ id: schema.pacientes.id })
          .from(schema.pacientes)
          .where(
            and(
              eq(schema.pacientes.tenantId, t.id),
              eq(schema.pacientes.activo, true),
            ),
          )
          .limit(1);
        return {
          industria: barberia?.industria,
          adminId: admin?.id,
          pacienteId: paciente?.id,
        };
      });
      if (info.industria && info.adminId) {
        detalles.push({
          id: t.id,
          slug: t.slug,
          industria: info.industria,
          adminId: info.adminId,
          pacienteId: info.pacienteId,
        });
      }
    }

    const vet = detalles.find((d) => d.industria === 'veterinaria');
    const otraVet = detalles.find(
      (d) => d.industria === 'veterinaria' && d.id !== vet?.id,
    );
    const noVet = detalles.find((d) => d.industria !== 'veterinaria');

    // El token debe llevar el rol real del usuario en la base de datos.
    for (const d of [vet, otraVet, noVet]) {
      if (d) d.adminId = await usuarioConRol(db, d.id, 'admin');
    }

    // Negocio no veterinaria recibe 403 en /pacientes/buscar y /registros-salud/proximas
    if (noVet) {
      const tokenNoVet = jwtService.sign({
        sub: noVet.adminId,
        tenantId: noVet.id,
        rol: 'admin',
      });
      await request(app.getHttpServer())
        .get('/pacientes/buscar?q=firulais')
        .set('Cookie', [`jwt=${tokenNoVet}`])
        .expect(403);

      await request(app.getHttpServer())
        .get('/registros-salud/proximas')
        .set('Cookie', [`jwt=${tokenNoVet}`])
        .expect(403);
    }

    if (vet) {
      const tokenVet = jwtService.sign({
        sub: vet.adminId,
        tenantId: vet.id,
        rol: 'admin',
      });

      // GET /pacientes/buscar se resuelve antes de GET /pacientes/:id
      const resBuscar = await request(app.getHttpServer())
        .get('/pacientes/buscar?q=&limite=10&desde=0')
        .set('Cookie', [`jwt=${tokenVet}`])
        .expect(200);
      expect(typeof resBuscar.body.total).toBe('number');
      expect(Array.isArray(resBuscar.body.items)).toBe(true);

      // Recepción no puede crear vacuna (403) ni anular registro (403)
      const tokenRecepcion = jwtService.sign({
        sub: await usuarioConRol(db, vet.id, 'recepcion'),
        tenantId: vet.id,
        rol: 'recepcion',
      });
      await request(app.getHttpServer())
        .post('/pacientes/11111111-1111-4111-8111-111111111111/registros')
        .set('Cookie', [`jwt=${tokenRecepcion}`])
        .send({ tipo: 'vacuna', fecha: '2026-12-01', nombre: 'Rabia' })
        .expect(403);

      await request(app.getHttpServer())
        .patch('/registros-salud/11111111-1111-4111-8111-111111111111/anular')
        .set('Cookie', [`jwt=${tokenRecepcion}`])
        .expect(403);

      // Validación DTO de fecha imposible (2026-02-31) y tipo control con lote/proximaDosis
      if (vet.pacienteId) {
        await request(app.getHttpServer())
          .post(`/pacientes/${vet.pacienteId}/registros`)
          .set('Cookie', [`jwt=${tokenVet}`])
          .send({ tipo: 'vacuna', fecha: '2026-02-31', nombre: 'Rabia' })
          .expect(400);

        await request(app.getHttpServer())
          .post(`/pacientes/${vet.pacienteId}/registros`)
          .set('Cookie', [`jwt=${tokenVet}`])
          .send({
            tipo: 'control',
            fecha: '2026-12-01',
            pesoLb: 12,
            lote: 'L-INVALIDO',
          })
          .expect(400);

        // PATCH /pacientes/:id/ficha con {"nombre": null} devuelve 400 (no 500)
        await request(app.getHttpServer())
          .patch(`/pacientes/${vet.pacienteId}/ficha`)
          .set('Cookie', [`jwt=${tokenVet}`])
          .send({ nombre: null })
          .expect(400);

        // GET /pacientes/:id no expone carnetToken e incluye numeroExpediente
        const resPaciente = await request(app.getHttpServer())
          .get(`/pacientes/${vet.pacienteId}`)
          .set('Cookie', [`jwt=${tokenVet}`])
          .expect(200);
        expect(resPaciente.body).not.toHaveProperty('carnetToken');
        expect(typeof resPaciente.body.numeroExpediente).toBe('number');
        expect(resPaciente.body.numeroExpediente).toBeGreaterThanOrEqual(1);

        // GET /pacientes/:id/ficha incluye numeroExpediente y búsqueda por EXP-XXXX funciona
        const resFicha = await request(app.getHttpServer())
          .get(`/pacientes/${vet.pacienteId}/ficha`)
          .set('Cookie', [`jwt=${tokenVet}`])
          .expect(200);
        expect(resFicha.body?.paciente?.numeroExpediente).toBe(
          resPaciente.body.numeroExpediente,
        );

        if (resPaciente.body.activo) {
          const expFormatted = `EXP-${String(resPaciente.body.numeroExpediente).padStart(4, '0')}`;
          const resBuscarExp = await request(app.getHttpServer())
            .get(`/pacientes/buscar?q=${expFormatted}`)
            .set('Cookie', [`jwt=${tokenVet}`])
            .expect(200);
          expect(
            resBuscarExp.body.items.some(
              (item: { id: string; numeroExpediente: number }) =>
                item.id === vet.pacienteId &&
                item.numeroExpediente === resPaciente.body.numeroExpediente,
            ),
          ).toBe(true);
        }
      }

      // Carácter NUL en query q se mapea a 400 (no 500)
      await request(app.getHttpServer())
        .get('/pacientes/buscar?q=a%00b')
        .set('Cookie', [`jwt=${tokenVet}`])
        .expect(400);

      // Aislamiento entre dos negocios distintos (otraVet o noVet con paciente)
      const pacienteAjeno =
        otraVet?.pacienteId ??
        noVet?.pacienteId ??
        '99999999-9999-4999-8999-999999999999';
      await request(app.getHttpServer())
        .get(`/pacientes/${pacienteAjeno}/ficha`)
        .set('Cookie', [`jwt=${tokenVet}`])
        .expect(404);

      if (noVet && vet.pacienteId) {
        const tokenNoVet = jwtService.sign({
          sub: noVet.adminId,
          tenantId: noVet.id,
          rol: 'admin',
        });
        await request(app.getHttpServer())
          .get(`/pacientes/${vet.pacienteId}/ficha`)
          .set('Cookie', [`jwt=${tokenNoVet}`])
          .expect(403);
      }
    }
  });

  it('rutas de foto de mascota: auth, 404 uniforme público y cabeceras', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await request(app.getHttpServer()).get(`/pacientes/${id}/foto`).expect(401);
    await request(app.getHttpServer())
      .delete(`/pacientes/${id}/foto`)
      .expect(401);
    await request(app.getHttpServer())
      .put(`/pacientes/${id}/foto`)
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'f.jpg')
      .expect(401);

    const tokenValido = 'abcdefghijklmnopqrstuvwxyzABCDEF0123456789_';
    const resA = await request(app.getHttpServer())
      .get(`/carnet/publico/slug-que-no-existe-e2e/${tokenValido}/foto`)
      .expect(404);
    const resB = await request(app.getHttpServer())
      .get('/carnet/publico/cualquier/corto/foto')
      .expect(404);
    for (const r of [resA, resB]) {
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['x-ratelimit-limit']).toBe('30');
    }
    expect(resA.body?.message).toBe(resB.body?.message);
  });

  it('PUT /pacientes/:id/foto valida archivo (400/413) y permisos con negocio veterinario real', async () => {
    const tenantsRes = await db.execute<{ id: string }>(
      sql`SELECT id FROM get_all_tenants_summary() WHERE estado_barberia = 'activo' AND bloqueado_por_plataforma = false`,
    );
    for (const t of tenantsRes.rows) {
      const info = await runInTenantScope(db, t.id, async (tx) => {
        const [b] = await tx
          .select({ industria: schema.barberias.industria })
          .from(schema.barberias)
          .where(eq(schema.barberias.id, t.id))
          .limit(1);
        const [admin] = await tx
          .select({ id: schema.usuarios.id })
          .from(schema.usuarios)
          .where(
            and(
              eq(schema.usuarios.tenantId, t.id),
              eq(schema.usuarios.rol, 'admin'),
            ),
          )
          .limit(1);
        const [p] = await tx
          .select({ id: schema.pacientes.id })
          .from(schema.pacientes)
          .where(
            and(
              eq(schema.pacientes.tenantId, t.id),
              eq(schema.pacientes.activo, true),
            ),
          )
          .limit(1);
        return {
          industria: b?.industria,
          adminId: admin?.id,
          pacienteId: p?.id,
        };
      });
      if (info.industria !== 'veterinaria' || !info.adminId || !info.pacienteId)
        continue;

      const jwt = jwtService.sign({
        sub: info.adminId,
        tenantId: t.id,
        rol: 'admin',
      });
      const url = `/pacientes/${info.pacienteId}/foto`;

      await request(app.getHttpServer())
        .put(url)
        .set('Cookie', [`jwt=${jwt}`])
        .expect(400);
      await request(app.getHttpServer())
        .put(url)
        .set('Cookie', [`jwt=${jwt}`])
        .attach('file', Buffer.from('<html>no es jpeg</html>'), {
          filename: 'x.jpg',
          contentType: 'image/jpeg',
        })
        .expect(400);
      await request(app.getHttpServer())
        .put(url)
        .set('Cookie', [`jwt=${jwt}`])
        .attach('file', Buffer.alloc(310 * 1024, 0xff), {
          filename: 'x.jpg',
          contentType: 'image/jpeg',
        })
        .expect(413);

      return;
    }
  });
});
