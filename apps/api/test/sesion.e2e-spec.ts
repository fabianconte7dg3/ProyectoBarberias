import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DRIZZLE_POOL_DB } from './../src/database/tenant/database.constants';
import { runInTenantScope } from './../src/database/tenant/tenant.utils';
import * as schema from './../src/database/schema';
import { usuarioConRol } from './helpers/usuario-con-rol';

describe('Sesión renovable del negocio (e2e)', () => {
  let app: INestApplication<App>;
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
    db = moduleFixture.get(DRIZZLE_POOL_DB);
  });

  afterAll(async () => {
    await app.close();
  });

  const cookieDe = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0];

  it('renueva con pausa del dueño y termina al cambiar el PIN, bloquear el negocio o cerrar sesión', async () => {
    const http = () => request(app.getHttpServer());
    const slug = `e2e-sesion-${Date.now()}`;
    const email = `${slug}@test.local`;

    const alta = await http()
      .post('/auth/barberias')
      .send({
        nombreComercial: 'E2E Sesión',
        slug,
        adminNombreCompleto: 'Dueño E2E',
        adminEmail: email,
        adminPassword: 'secreto-e2e',
      })
      .expect(201);
    const tenantId = alta.body.tenantId as string;

    const empleadoId = await usuarioConRol(db, tenantId, 'empleado');
    const ponerPin = async (pin: string) => {
      const pinAcceso = await bcrypt.hash(pin, 10);
      await runInTenantScope(db, tenantId, (tx) =>
        tx
          .update(schema.usuarios)
          .set({ pinAcceso })
          .where(eq(schema.usuarios.id, empleadoId)),
      );
    };
    const actualizarNegocio = (
      valores: Partial<typeof schema.barberias.$inferInsert>,
    ) =>
      runInTenantScope(db, tenantId, (tx) =>
        tx
          .update(schema.barberias)
          .set(valores)
          .where(eq(schema.barberias.id, tenantId)),
      );
    await ponerPin('1234');

    const loginAdmin = await http()
      .post('/auth/login/admin')
      .send({ slug, email, password: 'secreto-e2e' })
      .expect(200);
    const admin = cookieDe(loginAdmin);
    expect(admin).toContain('Max-Age=43200');

    const me = await http().get('/auth/me').set('Cookie', admin).expect(200);
    for (const interno of ['sesion', 'ini', 'sid', 'cv']) {
      expect(me.body).not.toHaveProperty(interno);
    }

    const empleado = cookieDe(
      await http()
        .post('/auth/login/staff')
        .send({ slug, userId: empleadoId, pin: '1234' })
        .expect(200),
    );

    // La pausa del dueño bloquea las mutaciones del equipo, pero no la renovación.
    await actualizarNegocio({ killSwitchActivo: true });
    await http().post('/clientes').set('Cookie', empleado).send({}).expect(503);
    const renovada = await http()
      .post('/auth/renovar')
      .set('Cookie', empleado)
      .expect(200);
    expect(renovada.body).toEqual({ message: 'Sesión renovada' });
    expect(cookieDe(renovada)).toMatch(/^jwt=.+HttpOnly/);
    await actualizarNegocio({ killSwitchActivo: false });

    await ponerPin('5678');
    await http().get('/auth/me').set('Cookie', cookieDe(renovada)).expect(401);

    for (const cierre of [
      { bloqueadoPorPlataforma: true },
      { estado: 'suspendido_pago' as const },
    ]) {
      await actualizarNegocio(cierre);
      await http().get('/auth/me').set('Cookie', admin).expect(401);
      await http().post('/auth/renovar').set('Cookie', admin).expect(401);
      await actualizarNegocio({
        bloqueadoPorPlataforma: false,
        estado: 'activo',
      });
    }

    await actualizarNegocio({ bloqueadoPorPlataforma: true });
    const bloqueado = await http()
      .post('/auth/login/staff')
      .send({ slug, userId: empleadoId, pin: '5678' })
      .expect(403);
    expect(bloqueado.body.message).toContain('bloqueada preventivamente');
    expect(bloqueado.headers['set-cookie']).toBeUndefined();
    await actualizarNegocio({ bloqueadoPorPlataforma: false });

    const otraVez = cookieDe(
      await http().post('/auth/renovar').set('Cookie', admin).expect(200),
    );
    await http().post('/auth/logout').set('Cookie', admin).expect(200);
    await http().post('/auth/renovar').set('Cookie', otraVez).expect(401);
    await http().get('/auth/me').set('Cookie', admin).expect(401);
  });
});
