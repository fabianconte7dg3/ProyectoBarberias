import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CustomThrottlerGuard } from './custom-throttler.guard';

describe('CustomThrottlerGuard', () => {
  const createGuard = () => {
    const storageService = {
      increment: jest.fn(),
    };
    const guard = new CustomThrottlerGuard(
      [{ ttl: 60000, limit: 10 }],
      storageService,
      new Reflector(),
    );
    const insertValues = jest.fn().mockResolvedValue(undefined);
    const insert = jest.fn().mockReturnValue({ values: insertValues });
    (guard as unknown as { db: { insert: typeof insert } }).db = { insert };
    return { guard, insertValues };
  };

  it('getTracker usa req.ip e ignora x-forwarded-for crudo', async () => {
    const { guard } = createGuard();
    const tracker = await (
      guard as unknown as {
        getTracker: (req: Record<string, unknown>) => Promise<string>;
      }
    ).getTracker({
      ip: '198.51.100.10',
      headers: { 'x-forwarded-for': '203.0.113.99' },
    });

    expect(tracker).toBe('198.51.100.10');
  });

  it('throwThrottlingException registra req.ip en alertas y nunca el header x-forwarded-for crudo', async () => {
    const { guard, insertValues } = createGuard();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          url: '/auth/login/admin',
          ip: '198.51.100.25',
          headers: { 'x-forwarded-for': '203.0.113.99' },
        }),
      }),
    } as unknown as ExecutionContext;

    await expect(
      (
        guard as unknown as {
          throwThrottlingException: (ctx: ExecutionContext) => Promise<void>;
        }
      ).throwThrottlingException(context),
    ).rejects.toThrow('Demasiadas peticiones. Por favor, intenta más tarde.');

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: 'rate_limit_login',
        metadatos: expect.objectContaining({
          ip: '198.51.100.25',
        }),
      }),
    );
  });
});
