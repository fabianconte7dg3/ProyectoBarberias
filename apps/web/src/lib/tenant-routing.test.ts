import { describe, it, expect, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  resolveTenantSubdomain,
  getTenantReservarPath,
  isValidTenantSlug,
} from './tenant-routing';
import { proxy } from '@/proxy';

describe('tenant-routing y proxy', () => {
  const originalRootHost = process.env.NEXT_PUBLIC_ROOT_HOST;

  afterEach(() => {
    if (originalRootHost === undefined) {
      delete process.env.NEXT_PUBLIC_ROOT_HOST;
    } else {
      process.env.NEXT_PUBLIC_ROOT_HOST = originalRootHost;
    }
  });

  it('valida el formato de slug igual que la API y rechaza caracteres de redirección abierta', () => {
    expect(isValidTenantSlug('qa-test')).toBe(true);
    expect(isValidTenantSlug('barberia123')).toBe(true);
    expect(isValidTenantSlug('/evil.com')).toBe(false);
    expect(isValidTenantSlug('\\evil.com')).toBe(false);
    expect(isValidTenantSlug('%2Fevil.com')).toBe(false);
    expect(isValidTenantSlug('../admin')).toBe(false);
    expect(isValidTenantSlug('Evil')).toBe(false);
    expect(isValidTenantSlug('qa_test')).toBe(false);
    expect(isValidTenantSlug('')).toBe(false);
  });

  it('identifica subdominios de tenant y excluye hosts raíz, reservados, IPs y dominios ajenos', () => {
    expect(resolveTenantSubdomain('localhost:3000')).toBeNull();
    expect(resolveTenantSubdomain('volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('www.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('api.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('admin.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('super-admin.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('super-admin.localhost:3000')).toBeNull();
    expect(resolveTenantSubdomain('127.0.0.1:3000')).toBeNull();
    expect(resolveTenantSubdomain('192.168.1.25:3000')).toBeNull();
    expect(resolveTenantSubdomain('[::1]:3000')).toBeNull();
    expect(resolveTenantSubdomain('::1')).toBeNull();
    expect(resolveTenantSubdomain('evil.com')).toBeNull();
    expect(resolveTenantSubdomain('qa-test.evil.com')).toBeNull();
    expect(resolveTenantSubdomain('localhost.evil.com')).toBeNull();
    expect(resolveTenantSubdomain('a.b.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('a.b.localhost:3000')).toBeNull();
    expect(resolveTenantSubdomain('qa-test.volumetrixpa.com')).toBe('qa-test');
    expect(resolveTenantSubdomain('qa-test.localhost:3000')).toBe('qa-test');
  });

  it('respeta NEXT_PUBLIC_ROOT_HOST de staging sin confundir su host raíz con un tenant', () => {
    process.env.NEXT_PUBLIC_ROOT_HOST = 'staging.volumetrixpa.com';
    expect(resolveTenantSubdomain('staging.volumetrixpa.com')).toBeNull();
    expect(resolveTenantSubdomain('qa-test.staging.volumetrixpa.com')).toBe('qa-test');
  });

  it('arma destino /reservar en subdominio, /<slug>/reservar en dominio raíz y null para slugs inválidos', () => {
    expect(getTenantReservarPath('qa-test', 'localhost:3000')).toBe('/qa-test/reservar');
    expect(getTenantReservarPath('qa-test', 'qa-test.volumetrixpa.com')).toBe('/reservar');
    expect(getTenantReservarPath('qa-test', 'otro.volumetrixpa.com')).toBe('/qa-test/reservar');
    expect(getTenantReservarPath('/evil.com', 'localhost:3000')).toBeNull();
    expect(getTenantReservarPath('\\evil.com', 'localhost:3000')).toBeNull();
    expect(getTenantReservarPath('%2Fevil.com', 'localhost:3000')).toBeNull();
  });

  it('proxy reescribe "/" en subdominio de tenant hacia "/<slug>/" sin duplicar ni reescribir IPs/reservados/ajenos', () => {
    const reqRootSubdomain = new NextRequest('http://qa-test.volumetrixpa.com/', {
      headers: { host: 'qa-test.volumetrixpa.com' },
    });
    const resRewrite = proxy(reqRootSubdomain);
    expect(resRewrite.headers.get('x-middleware-rewrite')).toBe(
      'http://qa-test.volumetrixpa.com/qa-test',
    );

    const reqWithSlug = new NextRequest('http://qa-test.volumetrixpa.com/qa-test/reservar', {
      headers: { host: 'qa-test.volumetrixpa.com' },
    });
    const resNext = proxy(reqWithSlug);
    expect(resNext.headers.get('x-middleware-rewrite')).toBeNull();

    for (const host of ['127.0.0.1:3000', 'super-admin.volumetrixpa.com', 'evil.com']) {
      const req = new NextRequest(`http://${host}/`, { headers: { host } });
      expect(proxy(req).headers.get('x-middleware-rewrite')).toBeNull();
    }
  });

  it('proxy permite /carnet/[token] en subdominio de tenant sin duplicar el slug', () => {
    const reqSubdomain = new NextRequest('http://vet-patitas.volumetrixpa.com/carnet/tok_123', {
      headers: { host: 'vet-patitas.volumetrixpa.com' },
    });
    const resRewrite = proxy(reqSubdomain);
    expect(resRewrite.headers.get('x-middleware-rewrite')).toBe(
      'http://vet-patitas.volumetrixpa.com/vet-patitas/carnet/tok_123',
    );

    const reqWithSlug = new NextRequest(
      'http://vet-patitas.volumetrixpa.com/vet-patitas/carnet/tok_123',
      { headers: { host: 'vet-patitas.volumetrixpa.com' } },
    );
    expect(proxy(reqWithSlug).headers.get('x-middleware-rewrite')).toBeNull();
  });
});
