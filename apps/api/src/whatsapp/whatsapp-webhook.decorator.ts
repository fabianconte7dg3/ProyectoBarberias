import { SetMetadata } from '@nestjs/common';

export const IS_WHATSAPP_WEBHOOK_KEY = 'isWhatsappWebhook';
export const WhatsappWebhook = () => SetMetadata(IS_WHATSAPP_WEBHOOK_KEY, true);
