/**
 * Identificador aleatorio para claves de idempotencia.
 * `crypto.randomUUID()` solo existe en contextos seguros (https o localhost);
 * `crypto.getRandomValues()` también está disponible al entrar por http en la red local.
 */
export function idAleatorio(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
