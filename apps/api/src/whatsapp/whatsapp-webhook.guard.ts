import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { IS_WHATSAPP_WEBHOOK_KEY } from './whatsapp-webhook.decorator';

const WEBHOOK_VERIFIED = Symbol('whatsappWebhookVerified');

function pickNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractBearerToken(authHeader: unknown): string | undefined {
  const raw = pickNonEmptyString(authHeader);
  if (!raw) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match ? pickNonEmptyString(match[1]) : undefined;
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256')
    .update(provided, 'utf8')
    .digest();
  const expectedDigest = createHash('sha256')
    .update(expected, 'utf8')
    .digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

@Injectable()
export class WhatsappWebhookGuard implements CanActivate {
  private readonly logger = new Logger(WhatsappWebhookGuard.name);

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (
      this.reflector &&
      typeof context.getHandler === 'function' &&
      typeof context.getClass === 'function'
    ) {
      const isWebhook = this.reflector.getAllAndOverride<boolean>(
        IS_WHATSAPP_WEBHOOK_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!isWebhook) {
        return true;
      }
    }

    const request = context.switchToHttp().getRequest<Request>() as Request & {
      [WEBHOOK_VERIFIED]?: boolean;
    };
    if (request?.[WEBHOOK_VERIFIED]) {
      return true;
    }

    const rawExpected =
      this.configService?.get<string>('WHATSAPP_WEBHOOK_SECRET') ??
      process.env.WHATSAPP_WEBHOOK_SECRET;
    const expectedSecret = pickNonEmptyString(rawExpected);

    // Falla cerrado: sin secreto configurado (o placeholder), rechaza siempre
    // (crítico en NODE_ENV=production y también en dev/test para no abrir el webhook).
    if (!expectedSecret || expectedSecret === 'CAMBIAR_ESTO') {
      if (process.env.NODE_ENV === 'production') {
        this.logger.warn(
          'WHATSAPP_WEBHOOK_SECRET no configurado en producción; webhook rechazado.',
        );
      }
      throw new UnauthorizedException('Webhook no autorizado.');
    }

    const headers = request.headers ?? {};
    const providedSecret =
      pickNonEmptyString(headers['x-webhook-secret']) ??
      pickNonEmptyString(headers['x-whatsapp-webhook-secret']) ??
      pickNonEmptyString(headers['apikey']) ??
      extractBearerToken(headers['authorization']) ??
      pickNonEmptyString(request.query?.token);

    if (!providedSecret || !safeCompareSecret(providedSecret, expectedSecret)) {
      throw new UnauthorizedException('Webhook no autorizado.');
    }

    request[WEBHOOK_VERIFIED] = true;
    return true;
  }
}
