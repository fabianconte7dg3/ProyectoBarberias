import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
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
});
