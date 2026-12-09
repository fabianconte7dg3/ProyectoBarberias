import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DRIZZLE_POOL_DB } from './../src/database/tenant/database.constants';
import { runInTenantScope } from './../src/database/tenant/tenant.utils';
import * as schema from './../src/database/schema';

describe('Accesos en modo soporte y recuperación del dueño (e2e)', () => {
  let app: INestApplication<App>;
  let db: NodePgDatabase<typeof schema>;
  let superToken: string;
  let superAdminId: string;
  let firmarSuperAdmin: (sub: string) => string;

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
    const jwt = moduleFixture.get(JwtService, { strict: false });
    firmarSuperAdmin = (sub) =>
      jwt.sign({
        sub,
        email: 'soporte@test.local',
        rol: 'superadmin',
        type: 'superadmin_access',
      });
    // Cuenta desechable en la base de pruebas; se borra al terminar.
    const [cuenta] = await db
      .insert(schema.plataformaAdmins)
      .values({
        email: `e2e-super-${Date.now()}@test.local`,
        passwordHash: 'sin-login',
        totpSecretCifrado: 'sin-login',
      })
      .returning({ id: schema.plataformaAdmins.id });
    superAdminId = cuenta.id;
    superToken = firmarSuperAdmin(superAdminId);
  });

  afterAll(async () => {
    await db
      .delete(schema.plataformaAdmins)
      .where(eq(schema.plataformaAdmins.id, superAdminId));
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const cookieDe = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0];
  const tokenDe = (url: string) => new URL(url).searchParams.get('token')!;

  it('las rutas de super admin exigen una cuenta existente y activa', async () => {
    const stats = (token: string) =>
      http().get('/super-admin/stats').set('Authorization', `Bearer ${token}`);
    const activar = (activo: boolean) =>
      db
        .update(schema.plataformaAdmins)
        .set({ activo })
        .where(eq(schema.plataformaAdmins.id, superAdminId));

    await stats(superToken).expect(200);
    await stats(firmarSuperAdmin(randomUUID())).expect(401);

    await activar(false);
    await stats(superToken).expect(401);
    await http()
      .post(`/super-admin/tenants/${randomUUID()}/recuperar-admin`)
      .set('Authorization', `Bearer ${superToken}`)
      .expect(401);
    await activar(true);
  });

  it('soporte no toca accesos y el dueño recupera el suyo con un enlace de un solo uso', async () => {
    const slug = `e2e-accesos-${Date.now()}`;
    const email = `${slug}@test.local`;
    const alta = await http()
      .post('/auth/barberias')
      .send({
        nombreComercial: 'E2E Accesos',
        slug,
        adminNombreCompleto: 'Dueño E2E',
        adminEmail: email,
        adminPassword: 'clave-vieja',
      })
      .expect(201);
    const tenantId = alta.body.tenantId as string;
    const login = (password: string) =>
      http().post('/auth/login/admin').send({ slug, email, password });
    const usuariosDelNegocio = () =>
      runInTenantScope(db, tenantId, (tx) =>
        tx
          .select()
          .from(schema.usuarios)
          .where(eq(schema.usuarios.tenantId, tenantId)),
      );

    const sesionDueno = cookieDe(await login('clave-vieja').expect(200));
    const invitacion = await http()
      .post('/usuarios/invite')
      .set('Cookie', sesionDueno)
      .send({ nombreCompleto: 'Empleado E2E', rol: 'empleado' })
      .expect(201);
    const tokenPersonal = invitacion.body.activationToken as string;
    const empleado = (await usuariosDelNegocio()).find(
      (u) => u.rol === 'empleado',
    )!;

    // Sesión de soporte: puede mirar, no crear ni cambiar accesos.
    const soporte = cookieDe(
      await http()
        .post(`/super-admin/tenants/${tenantId}/impersonar`)
        .set('Authorization', `Bearer ${superToken}`)
        .expect(200),
    );
    await http().get('/usuarios').set('Cookie', soporte).expect(200);
    await http()
      .post('/usuarios/invite')
      .set('Cookie', soporte)
      .send({ nombreCompleto: 'Intruso', rol: 'recepcion' })
      .expect(403);
    await http()
      .post(`/usuarios/${empleado.id}/reset-pin`)
      .set('Cookie', soporte)
      .send({ nuevoPin: '4321' })
      .expect(403);
    await http().post('/auth/renovar').set('Cookie', soporte).expect(403);
    const sinCambios = await usuariosDelNegocio();
    expect(sinCambios.map((u) => u.nombreCompleto)).not.toContain('Intruso');
    expect(sinCambios.find((u) => u.id === empleado.id)!.pinAcceso).toBeNull();

    // Solo SuperAdmin genera el enlace.
    const ruta = `/super-admin/tenants/${tenantId}/recuperar-admin`;
    await http().post(ruta).expect(401);
    await http().post(ruta).set('Cookie', sesionDueno).expect(401);
    await http().post(ruta).set('Cookie', soporte).expect(401);
    const generar = (id = tenantId) =>
      http()
        .post(`/super-admin/tenants/${id}/recuperar-admin`)
        .set('Authorization', `Bearer ${superToken}`);
    await generar(randomUUID()).expect(404);

    const primero = await generar().expect(200);
    expect(primero.body.activationUrl).toContain(`/${slug}/activar-admin?`);
    const horas =
      (new Date(primero.body.expiraEn as string).getTime() - Date.now()) / 36e5;
    expect(horas).toBeGreaterThan(23.9);
    expect(horas).toBeLessThanOrEqual(24);
    const anterior = tokenDe(primero.body.activationUrl as string);
    const vigente = tokenDe(
      (await generar().expect(200)).body.activationUrl as string,
    );

    const activarAdmin = (token: string, extra: object = {}) =>
      http()
        .post('/super-admin/activar-admin')
        .send({ token, passwordNueva: 'clave-nueva', ...extra });

    await activarAdmin(anterior).expect(404);
    // Cada token solo sirve en su propio endpoint.
    await http()
      .post('/usuarios/activar')
      .send({ token: vigente, pin: '1234' })
      .expect(404);
    await activarAdmin(tokenPersonal).expect(404);
    const intactos = await usuariosDelNegocio();
    expect(intactos.find((u) => u.rol === 'admin')!.pinAcceso).toBeNull();
    expect(intactos.find((u) => u.id === empleado.id)!.password).toBeNull();

    // Hasta usar el enlace, la contraseña y las sesiones actuales siguen.
    await login('clave-vieja').expect(200);
    await http().get('/auth/me').set('Cookie', sesionDueno).expect(200);

    // Un id en el cuerpo no cambia a quién afecta.
    await activarAdmin(vigente, { userId: empleado.id }).expect(200);
    await activarAdmin(vigente).expect(404);
    await http().get('/auth/me').set('Cookie', sesionDueno).expect(401);
    await login('clave-vieja').expect(401);
    await login('clave-nueva').expect(200);

    const vencido = tokenDe(
      (await generar().expect(200)).body.activationUrl as string,
    );
    await runInTenantScope(db, tenantId, (tx) =>
      tx
        .update(schema.usuarios)
        .set({ tokenExpiraEn: new Date(Date.now() - 1000) })
        .where(eq(schema.usuarios.tokenActivacion, vencido)),
    );
    await activarAdmin(vencido).expect(400);

    const registros = await runInTenantScope(db, tenantId, (tx) =>
      tx
        .select()
        .from(schema.auditLogs)
        .where(
          and(
            eq(schema.auditLogs.tenantId, tenantId),
            eq(schema.auditLogs.accion, 'recuperacion_acceso_admin'),
          ),
        )
        .orderBy(schema.auditLogs.createdAt),
    );
    expect(
      registros.map((r) => (r.payloadDespues as { evento: string }).evento),
    ).toEqual([
      'enlace_generado',
      'enlace_generado',
      'enlace_usado',
      'enlace_generado',
    ]);
    expect(JSON.stringify(registros)).not.toContain('rec_');
  });
});
