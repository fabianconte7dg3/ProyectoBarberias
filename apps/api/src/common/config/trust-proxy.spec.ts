import { resolveTrustProxy } from './trust-proxy';

describe('resolveTrustProxy', () => {
  it('devuelve 1 por defecto en producción y false fuera de producción', () => {
    expect(resolveTrustProxy(undefined, 'production')).toBe(1);
    expect(resolveTrustProxy('', 'production')).toBe(1);
    expect(resolveTrustProxy(undefined, 'development')).toBe(false);
    expect(resolveTrustProxy(undefined, 'test')).toBe(false);
  });

  it('respeta valores explícitos de TRUST_PROXY', () => {
    expect(resolveTrustProxy('1', 'development')).toBe(1);
    expect(resolveTrustProxy('2', 'production')).toBe(2);
    expect(resolveTrustProxy('0', 'production')).toBe(false);
    expect(resolveTrustProxy('false', 'production')).toBe(false);
  });

  it('rechaza valores no válidos como "true" o texto arbitrario', () => {
    expect(() => resolveTrustProxy('true', 'production')).toThrow(
      /TRUST_PROXY inválido/,
    );
    expect(() => resolveTrustProxy('-1', 'production')).toThrow(
      /TRUST_PROXY inválido/,
    );
  });
});
