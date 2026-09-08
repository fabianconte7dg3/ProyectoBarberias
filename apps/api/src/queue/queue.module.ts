import { Module, OnModuleInit } from '@nestjs/common';
import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { CitasProcessor } from './citas.processor';
import { CanaryProcessor } from './canary.processor';
import { SuscripcionesProcessor } from './suscripciones.processor';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { DatabaseModule } from '../database/database.module';

@Module({
  imports: [
    DatabaseModule,
    WhatsappModule,
    BullModule.registerQueue(
      {
        name: 'CITAS_QUEUE',
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: 'CANARY_QUEUE',
        defaultJobOptions: {
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: 'SUSCRIPCIONES_QUEUE',
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 60000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
    ),
  ],
  providers: [CitasProcessor, CanaryProcessor, SuscripcionesProcessor],
  exports: [BullModule],
})
export class QueueModule implements OnModuleInit {
  constructor(
    @InjectQueue('CANARY_QUEUE') private readonly canaryQueue: Queue,
    @InjectQueue('SUSCRIPCIONES_QUEUE')
    private readonly suscripcionesQueue: Queue,
  ) {}

  async onModuleInit() {
    try {
      await this.canaryQueue.add(
        'VERIFY_RLS',
        {},
        {
          repeat: { pattern: '0 * * * *' },
          jobId: 'canary-rls-hourly-job',
        },
      );
    } catch (err) {
      console.error('Error al inicializar Canary Queue:', err);
    }

    try {
      // Una vez por día a las 03:00. No hace falta más: la prueba se mide en días,
      // así que como mucho un tenant vencido sigue activo unas horas de más.
      await this.suscripcionesQueue.add(
        'BARRER_TRIALS_VENCIDOS',
        {},
        {
          repeat: { pattern: '0 3 * * *' },
          jobId: 'suscripciones-trials-vencidos-diario',
        },
      );
    } catch (err) {
      console.error('Error al inicializar Suscripciones Queue:', err);
    }
  }
}
