import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AppModule } from './../src/app.module';
import { configureTrustProxy } from './../src/common/config/trust-proxy';

async function createTestApp(
  trustProxyEnv: string | undefined,
  nodeEnv: string,
): Promise<NestExpressApplication> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureTrustProxy(app, trustProxyEnv, nodeEnv);
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.init();
  return app;
}

describe('Rate limiting y trust proxy (e2e)', () => {
  describe('sin trust proxy (fuera de producción)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp(undefined, 'test');
    });

    afterAll(async () => {
      await app.close();
    });

    it('ignora X-Forwarded-For y comparte contador entre headers distintos', async () => {
      // Límite de /citas/publica = 10 req/min por IP
      for (let i = 0; i < 10; i++) {
        const res = await request(app.getHttpServer())
          .post('/citas/publica')
          .set('x-tenant-slug', 'slug-no-existe')
          .set('x-forwarded-for', '198.51.100.10')
          .send({});
        expect(res.status).not.toBe(429);
      }

      // Otro X-Forwarded-For sigue golpeando el mismo contador de socket (429)
      const resOtroHeader = await request(app.getHttpServer())
        .post('/citas/publica')
        .set('x-tenant-slug', 'slug-no-existe')
        .set('x-forwarded-for', '198.51.100.11')
        .send({});
      expect(resOtroHeader.status).toBe(429);
    });
  });

  describe('con TRUST_PROXY=1 (detrás de Caddy)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp('1', 'production');
    });

    afterAll(async () => {
      await app.close();
    });

    it('separa contadores para dos X-Forwarded-For distintos y bloquea falsificación previa al proxy', async () => {
      // Cliente A agota sus 10 peticiones en /citas/publica
      for (let i = 0; i < 10; i++) {
        const res = await request(app.getHttpServer())
          .post('/citas/publica')
          .set('x-tenant-slug', 'slug-no-existe')
          .set('x-forwarded-for', '198.51.100.20')
          .send({});
        expect(res.status).not.toBe(429);
      }

      const resAgotadoA = await request(app.getHttpServer())
        .post('/citas/publica')
        .set('x-tenant-slug', 'slug-no-existe')
        .set('x-forwarded-for', '198.51.100.20')
        .send({});
      expect(resAgotadoA.status).toBe(429);

      // Falsificación de X-Forwarded-For a la izquierda antes del único salto confiable (Caddy)
      // debe seguir resolviendo 198.51.100.20 y devolver 429
      const resFalsificado = await request(app.getHttpServer())
        .post('/citas/publica')
        .set('x-tenant-slug', 'slug-no-existe')
        .set('x-forwarded-for', '203.0.113.99, 198.51.100.20')
        .send({});
      expect(resFalsificado.status).toBe(429);

      // Cliente B con otra IP real tiene su propio contador intacto
      const resClienteB = await request(app.getHttpServer())
        .post('/citas/publica')
        .set('x-tenant-slug', 'slug-no-existe')
        .set('x-forwarded-for', '198.51.100.21')
        .send({});
      expect(resClienteB.status).not.toBe(429);
    });

    it('GET /tenants/publico/:slug tiene límite propio holgado (> 120 req/min desde una sola IP SSR)', async () => {
      let lastLimitHeader: string | undefined;
      for (let i = 0; i < 130; i++) {
        const res = await request(app.getHttpServer())
          .get('/tenants/publico/slug-ssr-inexistente')
          .set('x-forwarded-for', '10.0.0.50');
        expect(res.status).toBe(404);
        lastLimitHeader = res.headers['x-ratelimit-limit'];
      }
      expect(Number(lastLimitHeader)).toBeGreaterThanOrEqual(1200);
    });
  });
});
