import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Resuelve el valor de `trust proxy` para Express según `TRUST_PROXY` y `NODE_ENV`.
 * - Si `TRUST_PROXY` está definida: entero >= 0 (0 o `"false"` lo desactivan).
 * - Si no está definida: `1` en producción (un salto detrás de Caddy) y `false` fuera.
 */
export function resolveTrustProxy(
  trustProxyEnv = process.env.TRUST_PROXY,
  nodeEnv = process.env.NODE_ENV,
): number | false {
  const raw = trustProxyEnv?.trim();
  if (raw !== undefined && raw !== '') {
    if (raw.toLowerCase() === 'false') {
      return false;
    }
    if (/^\d+$/.test(raw)) {
      const hops = Number.parseInt(raw, 10);
      return hops > 0 ? hops : false;
    }
    throw new Error(
      `TRUST_PROXY inválido: "${trustProxyEnv}". Debe ser un entero >= 0 (ej. 1) o "false".`,
    );
  }

  return nodeEnv === 'production' ? 1 : false;
}

/**
 * Aplica la configuración de `trust proxy` en la instancia Express de NestJS.
 */
export function configureTrustProxy(
  app: NestExpressApplication,
  trustProxyEnv = process.env.TRUST_PROXY,
  nodeEnv = process.env.NODE_ENV,
): number | false {
  const trustProxy = resolveTrustProxy(trustProxyEnv, nodeEnv);
  app.set('trust proxy', trustProxy);
  return trustProxy;
}
