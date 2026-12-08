import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { WhatsappService } from './whatsapp.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';

describe('WhatsappService', () => {
  let service: WhatsappService;
  let db: { query: { whatsappConfig: { findFirst: jest.Mock } } };
  let fetchSpy: jest.SpyInstance;

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    db = {
      query: {
        whatsappConfig: {
          findFirst: jest.fn().mockResolvedValue({
            tenantId: TENANT_ID,
            estado: 'conectado',
            evolutionServerUrl: 'https://evo.test',
            evolutionInstanceName: 'inst-1',
          }),
        },
      },
    };
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(''),
    } as Response);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsappService,
        { provide: DRIZZLE_POOL_DB, useValue: db },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('evo-secret') },
        },
      ],
    }).compile();

    service = module.get<WhatsappService>(WhatsappService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('agrega el código de país 507 al enviar mensajes a teléfonos antiguos locales sin prefijo', async () => {
    const ok = await service.enviarMensajeTexto(
      TENANT_ID,
      '6123-4567',
      'Recordatorio de cita',
    );

    expect(ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://evo.test/message/sendText/inst-1',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          number: '50761234567',
          text: 'Recordatorio de cita',
        }),
      }),
    );
  });

  it('conserva el código de país para números E.164 internacionales', async () => {
    await service.enviarMensajeTexto(TENANT_ID, '+1 305 555 0199', 'Hola');

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://evo.test/message/sendText/inst-1',
      expect.objectContaining({
        body: JSON.stringify({
          number: '13055550199',
          text: 'Hola',
        }),
      }),
    );
  });
});
