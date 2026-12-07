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
