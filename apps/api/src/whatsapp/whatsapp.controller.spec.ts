import { Test, TestingModule } from '@nestjs/testing';
import { PgDialect } from 'drizzle-orm/pg-core';
import { type SQL } from 'drizzle-orm';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';

describe('WhatsappController', () => {
  let controller: WhatsappController;
  let whatsappService: { enviarMensajeTexto: jest.Mock };
  let capturedWhere: unknown;
  let db: { transaction: jest.Mock };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    capturedWhere = undefined;
    whatsappService = {
      enviarMensajeTexto: jest.fn().mockResolvedValue(true),
    };
    const tx = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockImplementation((arg) => {
            capturedWhere = arg;
            return Promise.resolve(undefined);
          }),
        }),
      }),
    };
    db = {
      transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [WhatsappController],
      providers: [
        { provide: WhatsappService, useValue: whatsappService },
        { provide: DRIZZLE_POOL_DB, useValue: db },
      ],
    }).compile();

    controller = module.get<WhatsappController>(WhatsappController);
  });

  it('actualiza ultimoMensajeRecibidoAt comparando por dígitos (E.164 y locales) y responde al webhook', async () => {
    const res = await controller.handleEvolutionWebhook(TENANT_ID, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '50761234567@s.whatsapp.net', fromMe: false },
        message: { conversation: '1' },
      },
    });

    expect(res).toEqual({ status: 'ok' });
    await new Promise((r) => setImmediate(r));

    const rendered = new PgDialect().sqlToQuery(capturedWhere as SQL);
    expect(rendered.sql).toContain('regexp_replace');
    expect(rendered.params).toEqual(
      expect.arrayContaining(['50761234567', '61234567']),
    );
    expect(whatsappService.enviarMensajeTexto).toHaveBeenCalledWith(
      TENANT_ID,
      '50761234567',
      expect.stringContaining('https://reserva.tuberberia.com/'),
    );
  });
});
