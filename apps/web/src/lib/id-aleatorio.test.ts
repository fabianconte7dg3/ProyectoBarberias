import { afterEach, describe, expect, it, vi } from 'vitest';
import { idAleatorio } from './id-aleatorio';

describe('idAleatorio', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('funciona sin crypto.randomUUID (http fuera de localhost)', () => {
    const { getRandomValues } = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: getRandomValues.bind(globalThis.crypto) });

    expect(idAleatorio()).toMatch(/^[0-9a-f]{32}$/);
    expect(idAleatorio()).not.toBe(idAleatorio());
  });
});
