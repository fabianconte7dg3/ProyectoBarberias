import { describe, it, expect, vi, beforeEach } from 'vitest';
import TenantIndexPage from './page';

class RedirectInterrupt extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

class NotFoundInterrupt extends Error {
  constructor() {
    super('NEXT_NOT_FOUND');
  }
}

const mockRedirect = vi.fn((url: string) => {
  throw new RedirectInterrupt(url);
});

const mockNotFound = vi.fn(() => {
  throw new NotFoundInterrupt();
});

const mockHeadersGet = vi.fn();

vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}));

vi.mock('next/headers', () => ({
  headers: async () => ({
    get: (name: string) => mockHeadersGet(name),
  }),
}));

describe('TenantIndexPage (/[tenantSlug])', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirige a /[tenantSlug]/reservar cuando se accede desde dominio raíz', async () => {
    mockHeadersGet.mockReturnValue('localhost:3000');

    await expect(
      TenantIndexPage({ params: Promise.resolve({ tenantSlug: 'qa-test' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/qa-test/reservar');

    expect(mockRedirect).toHaveBeenCalledWith('/qa-test/reservar');
  });

  it('redirige a /reservar respetando subdominio de proxy.ts', async () => {
    mockHeadersGet.mockReturnValue('qa-test.volumetrixpa.com');

    await expect(
      TenantIndexPage({ params: Promise.resolve({ tenantSlug: 'qa-test' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/reservar');

    expect(mockRedirect).toHaveBeenCalledWith('/reservar');
  });

  it('rechaza con notFound() slugs malformados sin redirigir a rutas externas (open redirect)', async () => {
    mockHeadersGet.mockReturnValue('localhost:3000');

    for (const badSlug of ['/evil.com', '\\evil.com', '%2Fevil.com', '../evil']) {
      await expect(
        TenantIndexPage({ params: Promise.resolve({ tenantSlug: badSlug }) }),
      ).rejects.toThrow('NEXT_NOT_FOUND');
    }

    expect(mockNotFound).toHaveBeenCalledTimes(4);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
