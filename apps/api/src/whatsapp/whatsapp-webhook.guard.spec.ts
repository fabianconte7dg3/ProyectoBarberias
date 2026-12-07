import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { WhatsappWebhookGuard } from './whatsapp-webhook.guard';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';
import { KillSwitchGuard } from '../common/guards/kill-switch.guard';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';

describe('WhatsappWebhookGuard', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.WHATSAPP_WEBHOOK_SECRET;
    delete process.env.NODE_ENV;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function createContext(opts: {
    headers?: Record<string, unknown>;
    query?: Record<string, unknown>;
  }): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: opts.headers ?? {},
          query: opts.query ?? {},
        }),
      }),
    } as unknown as ExecutionContext;
  }

  function makeGuard(secret?: string) {
    const configService = {
      get: jest.fn((key: string) =>
        key === 'WHATSAPP_WEBHOOK_SECRET' ? secret : undefined,
      ),
    } as unknown as ConfigService;
    return new WhatsappWebhookGuard(configService);
  }

  it('rechaza (fail closed) en producción si no hay WHATSAPP_WEBHOOK_SECRET configurado', () => {
    process.env.NODE_ENV = 'production';
    const guard = makeGuard(undefined);

    expect(() => guard.canActivate(createContext({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('rechaza si el secreto configurado es el placeholder CAMBIAR_ESTO', () => {
    process.env.NODE_ENV = 'production';
    const guard = makeGuard('CAMBIAR_ESTO');

    expect(() =>
      guard.canActivate(
        createContext({ headers: { 'x-webhook-secret': 'CAMBIAR_ESTO' } }),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('rechaza si no hay secreto configurado en entorno no productivo', () => {
    process.env.NODE_ENV = 'development';
    const guard = makeGuard(undefined);

    expect(() => guard.canActivate(createContext({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('rechaza si no se envía token ni cabecera', () => {
    const guard = makeGuard('mi-secreto-super-largo');

    expect(() => guard.canActivate(createContext({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('rechaza si el token es incorrecto (misma o distinta longitud)', () => {
    const guard = makeGuard('secreto-correcto-123');

    expect(() =>
      guard.canActivate(
        createContext({
          headers: { 'x-webhook-secret': 'secreto-incorrecto' },
        }),
      ),
    ).toThrow(UnauthorizedException);

    expect(() =>
      guard.canActivate(
        createContext({ query: { token: 'secreto-correcto-124' } }),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('acepta token válido por cabecera x-webhook-secret, apikey, Bearer o ?token=', () => {
    const secret = 'secreto-webhook-prod-2026';
    const guard = makeGuard(secret);

    expect(
      guard.canActivate(
        createContext({ headers: { 'x-webhook-secret': secret } }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(createContext({ headers: { apikey: secret } })),
    ).toBe(true);

    expect(
      guard.canActivate(
        createContext({ headers: { authorization: `Bearer ${secret}` } }),
      ),
    ).toBe(true);

    expect(guard.canActivate(createContext({ query: { token: secret } }))).toBe(
      true,
    );
  });

  it('no incluye el secreto ni el token recibido en mensajes de error ni logs', () => {
    const guard = makeGuard('secreto-real-no-loggear');
    const warnSpy = jest
      .spyOn((guard as any).logger, 'warn')
      .mockImplementation(() => {});
    const logSpy = jest
      .spyOn((guard as any).logger, 'log')
      .mockImplementation(() => {});

    try {
      guard.canActivate(
        createContext({ query: { token: 'token-enviado-secreto' } }),
      );
    } catch (err: any) {
      expect(err.message).not.toContain('secreto-real-no-loggear');
      expect(err.message).not.toContain('token-enviado-secreto');
    }

    for (const call of [...warnSpy.mock.calls, ...logSpy.mock.calls]) {
      const msg = JSON.stringify(call);
      expect(msg).not.toContain('secreto-real-no-loggear');
      expect(msg).not.toContain('token-enviado-secreto');
    }
  });

  describe('orden de guards junto a KillSwitchGuard', () => {
    const TENANT_ID = '11111111-1111-4111-8111-111111111111';
    const SECRET = 'secreto-webhook-e2e-guard';

    async function buildTestApp(killSwitchActivo: boolean) {
      const selectLimitMock = jest
        .fn()
        .mockResolvedValue([
          { killSwitchActivo, bloqueadoPorPlataforma: false },
        ]);
      const txMock = {
        execute: jest.fn().mockResolvedValue({ rows: [{ ct: TENANT_ID }] }),
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: selectLimitMock,
            }),
          }),
        }),
      };
      const dbMock = {
        execute: jest.fn(),
        transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<any>) =>
          cb(txMock),
        ),
      };

      const moduleRef = await Test.createTestingModule({
        controllers: [WhatsappController],
        providers: [
          {
            provide: WhatsappService,
            useValue: { enviarMensajeTexto: jest.fn() },
          },
          { provide: DRIZZLE_POOL_DB, useValue: dbMock },
          {
            provide: ConfigService,
            useValue: {
              get: (k: string) =>
                k === 'WHATSAPP_WEBHOOK_SECRET' ? SECRET : undefined,
            },
          },
          WhatsappWebhookGuard,
          { provide: APP_GUARD, useClass: JwtAuthGuard },
          { provide: APP_GUARD, useClass: WhatsappWebhookGuard },
          { provide: APP_GUARD, useClass: KillSwitchGuard },
          { provide: APP_GUARD, useClass: RolesGuard },
        ],
      }).compile();

      const app = moduleRef.createNestApplication();
      await app.init();
      return { app, dbMock };
    }

    it('sin secreto válido responde 401 sin consultar la BD aun con killSwitchActivo=true', async () => {
      const { app, dbMock } = await buildTestApp(true);
      try {
        await request(app.getHttpServer())
          .post(`/whatsapp/webhook/${TENANT_ID}`)
          .send({ event: 'messages.upsert' })
          .expect(401);

        expect(dbMock.transaction).not.toHaveBeenCalled();
        expect(dbMock.execute).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    });

    it('con secreto válido mantiene el kill-switch (503) cuando killSwitchActivo=true', async () => {
      const { app, dbMock } = await buildTestApp(true);
      try {
        await request(app.getHttpServer())
          .post(`/whatsapp/webhook/${TENANT_ID}`)
          .set('x-webhook-secret', SECRET)
          .send({ event: 'messages.upsert' })
          .expect(503);

        expect(dbMock.transaction).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
      }
    });
  });
});
