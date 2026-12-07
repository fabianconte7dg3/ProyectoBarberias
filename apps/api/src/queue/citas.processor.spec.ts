import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { CitasProcessor } from './citas.processor';
import type { WhatsappService } from '../whatsapp/whatsapp.service';
import type * as schema from '../database/schema';

describe('CitasProcessor', () => {
  let processor: CitasProcessor;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    const db = {} as unknown as NodePgDatabase<typeof schema>;
    const whatsapp = {} as unknown as WhatsappService;
    const emitter = { emit: jest.fn() } as unknown as EventEmitter2;
    processor = new CitasProcessor(db, whatsapp, emitter);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    'recordatorio_24h',
    'cancelacion_retraso',
    'solicitar_confirmacion',
    'liberar_si_no_confirmo',
  ])('registra warn cuando %s llega sin citaId o tenantId', async (jobName) => {
    await processor.process({
      id: 'job-1',
      name: jobName,
      data: { citaId: 'c1' },
    } as unknown as Job);

    await processor.process({
      id: 'job-2',
      name: jobName,
      data: { tenantId: 't1' },
    } as unknown as Job);

    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('registra warn cuando recordatorio_deuda o cierre_emergencia_masivo llegan sin ID', async () => {
    await processor.process({
      id: 'job-3',
      name: 'recordatorio_deuda',
      data: {},
    } as unknown as Job);

    await processor.process({
      id: 'job-4',
      name: 'cierre_emergencia_masivo',
      data: {},
    } as unknown as Job);

    expect(warnSpy).toHaveBeenCalledTimes(2);
  });
});
