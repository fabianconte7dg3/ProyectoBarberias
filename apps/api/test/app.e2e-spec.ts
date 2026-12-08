import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import { sql, eq, and } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DRIZZLE_POOL_DB } from './../src/database/tenant/database.constants';
import { runInTenantScope } from './../src/database/tenant/tenant.utils';
import * as schema from './../src/database/schema';

describe('AppController (e2e)', () => {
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

  it('/health (GET) es público y responde 200 ok', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('/ (GET) exige autenticación JWT (401)', () => {
    return request(app.getHttpServer()).get('/').expect(401);
  });

  it('/whatsapp/webhook/:tenantId (POST) rechaza peticiones sin secreto válido (401)', () => {
    return request(app.getHttpServer())
      .post('/whatsapp/webhook/11111111-1111-4111-8111-111111111111')
      .send({ event: 'messages.upsert' })
      .expect(401);
  });

  it('/horarios/disponibilidad?empleadoId=x (GET) devuelve 400 en vez de 500 por UUID inválido', () => {
    return request(app.getHttpServer())
      .get('/horarios/disponibilidad?empleadoId=x&fecha=2026-12-07')
      .expect(400);
  });

  it('/auth/me (GET) exige autenticación JWT (401)', () => {
    return request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('/auth/me (GET) devuelve tenantSlug de la sesión respetando RLS y preserva claims de impersonación', async () => {
    const tenantsRes = await db.execute<{
      id: string;
      slug: string;
      estado_barberia: string;
      bloqueado_por_plataforma: boolean;
    }>(
      sql`SELECT id, slug, estado_barberia, bloqueado_por_plataforma FROM get_all_tenants_summary() WHERE estado_barberia = 'activo' AND bloqueado_por_plataforma = false LIMIT 1`,
    );
    const tenant = tenantsRes.rows[0];
    if (!tenant) return;

    const usuario = await runInTenantScope(db, tenant.id, async (tx) => {
      const [u] = await tx
        .select({
          id: schema.usuarios.id,
          rol: schema.usuarios.rol,
          nombreCompleto: schema.usuarios.nombreCompleto,
        })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.tenantId, tenant.id),
            eq(schema.usuarios.activo, true),
          ),
        )
        .limit(1);
      return u;
    });
    if (!usuario) return;

    const token = jwtService.sign({
      sub: usuario.id,
      tenantId: tenant.id,
      rol: usuario.rol,
      imp: true,
      impBy: '00000000-0000-4000-8000-000000000001',
      impByEmail: 'soporte@volumetrixpa.com',
    });

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', [`jwt=${token}`])
      .expect(200);

    expect(res.body).toEqual(
      expect.objectContaining({
        userId: usuario.id,
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        rol: usuario.rol,
        nombreCompleto: usuario.nombreCompleto,
        imp: true,
        impByEmail: 'soporte@volumetrixpa.com',
      }),
    );
  });

  it('/auth/login/admin (POST) rechaza sin setear cookie cuando el slug no corresponde al usuario', async () => {
    const tenantsRes = await db.execute<{
      id: string;
      slug: string;
      estado_barberia: string;
      bloqueado_por_plataforma: boolean;
    }>(
      sql`SELECT id, slug, estado_barberia, bloqueado_por_plataforma FROM get_all_tenants_summary() WHERE estado_barberia = 'activo' AND bloqueado_por_plataforma = false LIMIT 2`,
    );
    if (tenantsRes.rows.length < 2) return;
    const [tenantA, tenantB] = tenantsRes.rows;

    const adminA = await runInTenantScope(db, tenantA.id, async (tx) => {
      const [u] = await tx
        .select({ email: schema.usuarios.email })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.tenantId, tenantA.id),
            eq(schema.usuarios.rol, 'admin'),
            eq(schema.usuarios.activo, true),
          ),
        )
        .limit(1);
      return u;
    });
    if (!adminA?.email) return;

    const res = await request(app.getHttpServer())
      .post('/auth/login/admin')
      .send({
        slug: tenantB.slug,
        email: adminA.email,
        password: 'cualquier-password-123',
      })
      .expect(401);

    expect(res.body?.message).toBe('Credenciales inválidas.');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('POST /clientes, PATCH /clientes/:id y DELETE /horarios/bloqueos/:id respetan roles, validación de teléfono, 409 y protección de lock_reserva', async () => {
    const tenantsRes = await db.execute<{
      id: string;
      slug: string;
      estado_barberia: string;
      bloqueado_por_plataforma: boolean;
    }>(
      sql`SELECT id, slug, estado_barberia, bloqueado_por_plataforma FROM get_all_tenants_summary() WHERE estado_barberia = 'activo' AND bloqueado_por_plataforma = false LIMIT 1`,
    );
    const tenant = tenantsRes.rows[0];
    if (!tenant) return;

    const usuario = await runInTenantScope(db, tenant.id, async (tx) => {
      const [u] = await tx
        .select({ id: schema.usuarios.id })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.tenantId, tenant.id),
            eq(schema.usuarios.activo, true),
          ),
        )
        .limit(1);
      return u;
    });
    if (!usuario) return;

    const tokenAdmin = jwtService.sign({
      sub: usuario.id,
      tenantId: tenant.id,
      rol: 'admin',
    });
    const tokenRecepcion = jwtService.sign({
      sub: usuario.id,
      tenantId: tenant.id,
      rol: 'recepcion',
    });
    const tokenEmpleado = jwtService.sign({
      sub: usuario.id,
      tenantId: tenant.id,
      rol: 'empleado',
    });

    // 1. Empleado puede llamar POST /clientes (QuickWalkIn), pero DTO rechaza teléfono inválido (400)
    await request(app.getHttpServer())
      .post('/clientes')
      .set('Cookie', [`jwt=${tokenEmpleado}`])
      .send({ nombreCompleto: 'Tel Malo', telefonoWhatsapp: '123' })
      .expect(400);

    // Teléfono válido (sin prefijo, regla Panamá) pasa con rol empleado
    const sufijo = String(Math.floor(100000 + Math.random() * 899999));
    const tel1 = `61${sufijo}`;
    const tel2 = `62${sufijo}`;
    const tel3 = `63${sufijo}`;

    const cli1Res = await request(app.getHttpServer())
      .post('/clientes')
      .set('Cookie', [`jwt=${tokenEmpleado}`])
      .send({ nombreCompleto: 'WalkIn E2E', telefonoWhatsapp: tel1 })
      .expect(201);
    const cli1Id = cli1Res.body.id as string;
    expect(cli1Res.body.telefonoWhatsapp).toBe(`+507${tel1}`);

    // POST /clientes/publico con formato alternativo 507XXXXXXXX reutiliza el mismo id (no duplica)
    const pubRes = await request(app.getHttpServer())
      .post('/clientes/publico')
      .set('x-tenant-slug', tenant.slug)
      .send({ nombreCompleto: 'Otro Nombre', telefonoWhatsapp: `507${tel1}` })
      .expect(201);
    expect(pubRes.body.id).toBe(cli1Id);

    const cli2Res = await request(app.getHttpServer())
      .post('/clientes')
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .send({ nombreCompleto: 'Segundo E2E', telefonoWhatsapp: tel2 })
      .expect(201);
    const cli2Id = cli2Res.body.id as string;
    expect(cli2Res.body.telefonoWhatsapp).toBe(`+507${tel2}`);

    // 2. Empleado NO puede modificar un cliente existente (403)
    await request(app.getHttpServer())
      .patch(`/clientes/${cli1Id}`)
      .set('Cookie', [`jwt=${tokenEmpleado}`])
      .send({ nombreCompleto: 'Intento Empleado' })
      .expect(403);

    // 3. Admin/Recepción sí pueden editar telefonoWhatsapp; duplicado -> 409 claro sin abortar tx
    await request(app.getHttpServer())
      .patch(`/clientes/${cli1Id}`)
      .set('Cookie', [`jwt=${tokenRecepcion}`])
      .send({ telefonoWhatsapp: 'abc' })
      .expect(400);

    const conflictRes = await request(app.getHttpServer())
      .patch(`/clientes/${cli1Id}`)
      .set('Cookie', [`jwt=${tokenRecepcion}`])
      .send({ telefonoWhatsapp: tel2 })
      .expect(409);
    expect(conflictRes.body?.message).toContain(tel2);

    const updatedRes = await request(app.getHttpServer())
      .patch(`/clientes/${cli1Id}`)
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .send({ telefonoWhatsapp: tel3 })
      .expect(200);
    expect(updatedRes.body.telefonoWhatsapp).toBe(`+507${tel3}`);

    const searchRes = await request(app.getHttpServer())
      .get(`/clientes?q=${encodeURIComponent(tel3)}`)
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .expect(200);
    expect(
      (searchRes.body as Array<{ id: string }>).some((c) => c.id === cli1Id),
    ).toBe(true);

    // 4. DELETE /horarios/bloqueos/:id solo admin, nunca lock_reserva
    const inicioBloqueo = new Date(Date.now() + 40 * 86400_000);
    const finBloqueo = new Date(inicioBloqueo.getTime() + 3600_000);
    const bloqueoRes = await request(app.getHttpServer())
      .post('/horarios/bloqueos')
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .send({
        empleadoId: usuario.id,
        inicio: inicioBloqueo.toISOString(),
        fin: finBloqueo.toISOString(),
        tipo: 'vacaciones',
        motivo: 'E2E delete test',
      })
      .expect(201);
    const bloqueoId = bloqueoRes.body.id as string;

    await request(app.getHttpServer())
      .delete('/horarios/bloqueos/no-es-uuid')
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .expect(400);

    await request(app.getHttpServer())
      .delete(`/horarios/bloqueos/${bloqueoId}`)
      .set('Cookie', [`jwt=${tokenEmpleado}`])
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/horarios/bloqueos/${bloqueoId}`)
      .set('Cookie', [`jwt=${tokenRecepcion}`])
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/horarios/bloqueos/${bloqueoId}`)
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .expect(200);

    // lock_reserva no puede eliminarse por admin (400)
    const [lockRow] = await runInTenantScope(db, tenant.id, (tx) =>
      tx
        .insert(schema.bloqueosTemporales)
        .values({
          tenantId: tenant.id,
          empleadoId: usuario.id,
          inicio: new Date(Date.now() + 41 * 86400_000),
          fin: new Date(Date.now() + 41 * 86400_000 + 1800_000),
          tipo: 'lock_reserva',
          origen: 'sistema',
          expiraEn: new Date(Date.now() + 600_000),
        })
        .returning(),
    );

    await request(app.getHttpServer())
      .delete(`/horarios/bloqueos/${lockRow.id}`)
      .set('Cookie', [`jwt=${tokenAdmin}`])
      .expect(400);

    // Limpieza
    await runInTenantScope(db, tenant.id, async (tx) => {
      await tx
        .delete(schema.bloqueosTemporales)
        .where(eq(schema.bloqueosTemporales.id, lockRow.id));
      await tx.delete(schema.clientes).where(eq(schema.clientes.id, cli1Id));
      await tx.delete(schema.clientes).where(eq(schema.clientes.id, cli2Id));
    });
  });

  it('POST /citas/grupo/publica rechaza más de 10 citas por @ArrayMaxSize (400)', () => {
    const citaBase = {
      clienteId: '11111111-1111-4111-8111-111111111111',
      empleadoId: '22222222-2222-4222-8222-222222222222',
      servicioId: '33333333-3333-4333-8333-333333333333',
      inicioEstimado: new Date(Date.now() + 3600000).toISOString(),
      origen: 'web_publica',
    };
    return request(app.getHttpServer())
      .post('/citas/grupo/publica')
      .set('x-tenant-slug', 'slug-no-existe')
      .send({ citas: Array.from({ length: 11 }, () => ({ ...citaBase })) })
      .expect(400);
  });

  it('POST /citas/publica, /citas/grupo/publica y /clientes/publico aplican rate limit específico por IP (429)', async () => {
    for (const path of [
      '/citas/publica',
      '/citas/grupo/publica',
      '/clientes/publico',
    ]) {
      let got429 = false;
      for (let i = 0; i < 15; i++) {
        const res = await request(app.getHttpServer())
          .post(path)
          .set('x-tenant-slug', 'slug-no-existe')
          .send({});
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      expect(got429).toBe(true);
    }
  });
});
