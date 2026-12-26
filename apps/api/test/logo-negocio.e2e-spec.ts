import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { crearJpeg } from './helpers/jpeg-fixture';
import { crearPng } from './helpers/png-fixture';
import {
  closeTestDb,
  crearEmpleadoFixture,
  crearTenantFixture,
} from './integration/setup/test-db';

describe('Logo del negocio (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let tenantA: { id: string; slug: string };
  let tenantB: { id: string; slug: string };
  let cookieAdminA: string;
  let cookieAdminB: string;
  let cookieEmpleadoA: string;

  const firmar = (sub: string, tenantId: string, rol: string) =>
    `jwt=${jwtService.sign({ sub, tenantId, rol })}`;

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

    tenantA = await crearTenantFixture({ nombreComercial: 'Logo E2E A' });
    tenantB = await crearTenantFixture({ nombreComercial: 'Logo E2E B' });
    const adminA = await crearEmpleadoFixture(tenantA.id, { rol: 'admin' });
    const empleadoA = await crearEmpleadoFixture(tenantA.id);
    const adminB = await crearEmpleadoFixture(tenantB.id, { rol: 'admin' });
    cookieAdminA = firmar(adminA.id, tenantA.id, 'admin');
    cookieEmpleadoA = firmar(empleadoA.id, tenantA.id, 'empleado');
    cookieAdminB = firmar(adminB.id, tenantB.id, 'admin');
  });

  afterAll(async () => {
    await app.close();
    await closeTestDb();
  });

  const url = '/usuarios/configuracion/logo';
  const subir = (cookie: string, buf: Buffer, nombre: string, tipo: string) =>
    request(app.getHttpServer())
      .put(url)
      .set('Cookie', [cookie])
      .attach('file', buf, { filename: nombre, contentType: tipo });

  it('sin sesión: 401 al subir y al quitar', async () => {
    await request(app.getHttpServer())
      .put(url)
      .attach('file', crearPng(), 'l.png')
      .expect(401);
    await request(app.getHttpServer()).delete(url).expect(401);
  });

  it('un usuario que no es admin no puede subir ni quitar (403)', async () => {
    await subir(cookieEmpleadoA, crearPng(), 'l.png', 'image/png').expect(403);
    await request(app.getHttpServer())
      .delete(url)
      .set('Cookie', [cookieEmpleadoA])
      .expect(403);
    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}/logo`)
      .expect(404);
  });

  it('valida el archivo: sin archivo 400, SVG 400, texto con mime de imagen 400, >300 KB 413', async () => {
    await request(app.getHttpServer())
      .put(url)
      .set('Cookie', [cookieAdminA])
      .expect(400);
    await subir(
      cookieAdminA,
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      'logo.png',
      'image/png',
    ).expect(400);
    await subir(
      cookieAdminA,
      Buffer.from('<html>no soy imagen</html>'),
      'x.jpg',
      'image/jpeg',
    ).expect(400);
    await subir(
      cookieAdminA,
      Buffer.alloc(310 * 1024, 0xff),
      'x.jpg',
      'image/jpeg',
    ).expect(413);
    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}/logo`)
      .expect(404);
  });

  it('el admin sube su logo y la ruta pública lo sirve con cabeceras correctas; el otro slug no lo ve', async () => {
    const res = await subir(
      cookieAdminA,
      crearPng(),
      'l.png',
      'image/png',
    ).expect(200);
    expect(res.body.logoArchivoUrl).toMatch(
      new RegExp(`^/tenants/publico/${tenantA.slug}/logo\\?v=\\d+$`),
    );

    const pub = await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}/logo`)
      .buffer(true)
      .parse((r, cb) => {
        const trozos: Buffer[] = [];
        r.on('data', (t: Buffer) => trozos.push(t));
        r.on('end', () => cb(null, Buffer.concat(trozos)));
      })
      .expect(200);
    expect(pub.headers['content-type']).toBe('image/png');
    expect(pub.headers['x-content-type-options']).toBe('nosniff');
    expect(pub.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(pub.headers['cache-control']).toMatch(/public/);
    expect(pub.headers['etag']).toBeDefined();
    expect((pub.body as Buffer).subarray(1, 4).toString()).toBe('PNG');

    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}/logo`)
      .set('If-None-Match', pub.headers['etag'])
      .expect(304);

    // B no tiene logo: su slug no devuelve el de A.
    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantB.slug}/logo`)
      .expect(404);

    const perfil = await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}`)
      .expect(200);
    expect(perfil.body.logoUrl).toBe(res.body.logoArchivoUrl);
    const perfilB = await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantB.slug}`)
      .expect(200);
    expect(perfilB.body.logoUrl).toBeNull();
  });

  it('cada negocio ve solo el suyo por la vía autenticada y la pública', async () => {
    await subir(cookieAdminB, crearJpeg(), 'b.jpg', 'image/jpeg').expect(200);

    const idA = await request(app.getHttpServer())
      .get('/usuarios/configuracion/identidad')
      .set('Cookie', [cookieAdminA])
      .expect(200);
    const idB = await request(app.getHttpServer())
      .get('/usuarios/configuracion/identidad')
      .set('Cookie', [cookieAdminB])
      .expect(200);
    expect(idA.body.logoArchivoUrl).toContain(`/${tenantA.slug}/logo`);
    expect(idB.body.logoArchivoUrl).toContain(`/${tenantB.slug}/logo`);
    expect(idA.body).not.toHaveProperty('slug');

    const a = await request(app.getHttpServer()).get(
      `/tenants/publico/${tenantA.slug}/logo`,
    );
    const b = await request(app.getHttpServer()).get(
      `/tenants/publico/${tenantB.slug}/logo`,
    );
    expect(a.headers['content-type']).toBe('image/png');
    expect(b.headers['content-type']).toBe('image/jpeg');

    // Quitar el de B no toca el de A.
    await request(app.getHttpServer())
      .delete(url)
      .set('Cookie', [cookieAdminB])
      .expect(200);
    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantB.slug}/logo`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/tenants/publico/${tenantA.slug}/logo`)
      .expect(200);
  });
});
