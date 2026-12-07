export interface PgErrorInfo {
  code?: string;
  constraint?: string;
  detail?: string;
  message: string;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (
    typeof error === 'number' ||
    typeof error === 'boolean' ||
    typeof error === 'bigint'
  ) {
    return String(error);
  }
  return 'Error desconocido';
}

export function extractPgError(error: unknown): PgErrorInfo {
  let current: unknown = error;
  const seen = new Set<unknown>();
  let fallbackMessage = getErrorMessage(error);

  for (let i = 0; i < 6 && current && typeof current === 'object'; i++) {
    if (seen.has(current)) break;
    seen.add(current);
    const obj = current as {
      code?: unknown;
      constraint?: unknown;
      detail?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const msg = typeof obj.message === 'string' ? obj.message : fallbackMessage;
    if (typeof obj.code === 'string') {
      return {
        code: obj.code,
        constraint:
          typeof obj.constraint === 'string' ? obj.constraint : undefined,
        detail: typeof obj.detail === 'string' ? obj.detail : undefined,
        message: msg,
      };
    }
    fallbackMessage = msg;
    current = obj.cause;
  }

  return { message: fallbackMessage };
}

export function getPgErrorCode(error: unknown): string | undefined {
  return extractPgError(error).code;
}
