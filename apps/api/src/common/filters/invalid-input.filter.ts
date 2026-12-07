import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { BaseExceptionFilter } from '@nestjs/core';

function walkErrorChain(error: unknown, maxDepth = 6): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;

  for (let i = 0; i < maxDepth && current && typeof current === 'object'; i++) {
    if (seen.has(current)) break;
    seen.add(current);
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }

  return chain;
}

interface ClassifiedInvalidInput {
  mapped: BadRequestException;
  code: string;
}

export function classifyInvalidInputException(
  exception: unknown,
): ClassifiedInvalidInput | null {
  if (exception instanceof HttpException) {
    return null;
  }

  const chain = walkErrorChain(exception);

  for (const err of chain) {
    const code = (err as { code?: unknown }).code;
    const message =
      typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';

    if (typeof code === 'string') {
      if (code === '22P02') {
        return {
          code,
          mapped: new BadRequestException(
            'Parámetro o identificador con formato inválido.',
          ),
        };
      }
      if (code === '22007') {
        return {
          code,
          mapped: new BadRequestException('Formato de fecha u hora inválido.'),
        };
      }
      if (code === '22008') {
        return {
          code,
          mapped: new BadRequestException('Fecha u hora fuera de rango.'),
        };
      }
      if (code === '22021') {
        return {
          code,
          mapped: new BadRequestException(
            'El texto contiene caracteres no válidos.',
          ),
        };
      }
      if (code === '22000' && /range/i.test(message)) {
        return {
          code,
          mapped: new BadRequestException('Rango de fechas u horas inválido.'),
        };
      }
    }

    const isRangeError =
      err instanceof RangeError ||
      (err as { name?: unknown }).name === 'RangeError';
    if (isRangeError && /invalid time value|invalid date/i.test(message)) {
      return {
        code: 'RangeError',
        mapped: new BadRequestException('Formato de fecha u hora inválido.'),
      };
    }
  }

  return null;
}

export function mapInvalidInputException(
  exception: unknown,
): BadRequestException | null {
  return classifyInvalidInputException(exception)?.mapped ?? null;
}

@Catch()
export class InvalidInputExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(InvalidInputExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      super.catch(exception, host);
      return;
    }

    const classified = classifyInvalidInputException(exception);
    if (classified) {
      const req =
        typeof host.switchToHttp === 'function'
          ? host.switchToHttp().getRequest<Request>()
          : host.getArgByIndex<Request | undefined>(0);
      const rawPath = req?.path ?? req?.originalUrl ?? req?.url ?? '';
      const ruta = rawPath.split('?')[0] || 'desconocida';
      const metodo = req?.method ? `${req.method} ` : '';
      this.logger.warn(
        `Entrada inválida convertida a 400: ${metodo}${ruta} (codigo=${classified.code})`,
      );
      super.catch(classified.mapped, host);
      return;
    }

    super.catch(exception, host);
  }
}
