import { Module } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappWebhookGuard } from './whatsapp-webhook.guard';
import { DatabaseModule } from '../database/database.module';

@Module({
  imports: [DatabaseModule],
  controllers: [WhatsappController],
  providers: [WhatsappService, WhatsappWebhookGuard],
  exports: [WhatsappService, WhatsappWebhookGuard],
})
export class WhatsappModule {}
