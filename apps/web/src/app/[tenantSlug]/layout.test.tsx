import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import TenantLayout, { generateMetadata } from './layout';

class NotFoundInterrupt extends Error {
  constructor() {
    super('NEXT_NOT_FOUND');
  }
}

const mockNotFound = vi.fn(() => {
  throw new NotFoundInterrupt();
});

vi.mock('next/navigation', () => ({
  notFound: () => mockNotFound(),
}));

const sampleTenant = {
  nombreComercial: 'Barbería El Rey',
  slug: 'el-rey',
  telefonoNegocio: null,
  colorPrimario: '#0f766e',
  logoUrl: null,
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('TenantLayout y generateMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('generateMetadata incluye el nombre del negocio en título y descripción', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(sampleTenant), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const metadata = await generateMetadata({
      params: Promise.resolve({ tenantSlug: 'el-rey' }),
    });

    expect(metadata.title).toEqual({
      default: 'Barbería El Rey',
      template: '%s · Barbería El Rey',
    });
    expect(metadata.description).toContain('Barbería El Rey');
  });

  it('generateMetadata usa respaldo Volumetrix si la API no responde o falla', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    const metadata = await generateMetadata({
      params: Promise.resolve({ tenantSlug: 'el-rey' }),
    });

    expect(metadata.title).toBe('Volumetrix');
    expect(metadata.description).toBeTruthy();
  });

  it('TenantLayout llama notFound() cuando el slug no existe (404) y renderiza hijos cuando existe', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify(sampleTenant), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
    );

    await expect(
      TenantLayout({
        params: Promise.resolve({ tenantSlug: 'no-existe' }),
        children: <div>Contenido</div>,
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);

    const element = await TenantLayout({
      params: Promise.resolve({ tenantSlug: 'el-rey' }),
      children: <div>Contenido activo</div>,
    });
    render(element);
    expect(screen.getByText('Contenido activo')).toBeTruthy();
  });

  it('no hace fetch cuando el slug tiene formato inválido en layout ni en generateMetadata', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    for (const badSlug of ['/evil.com', '\\evil.com', 'EvilSlug']) {
      const metadata = await generateMetadata({
        params: Promise.resolve({ tenantSlug: badSlug }),
      });
      expect(metadata.title).toBe('Volumetrix');

      await expect(
        TenantLayout({
          params: Promise.resolve({ tenantSlug: badSlug }),
          children: <div>Contenido</div>,
        }),
      ).rejects.toThrow('NEXT_NOT_FOUND');
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockNotFound).toHaveBeenCalledTimes(3);
  });

  it('no rompe la página cuando GET /tenants/publico/:slug devuelve 429 en SSR', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 429 })),
    );

    const metadata = await generateMetadata({
      params: Promise.resolve({ tenantSlug: 'barberia-saturada' }),
    });
    expect(metadata.title).toBe('Volumetrix');

    const element = await TenantLayout({
      params: Promise.resolve({ tenantSlug: 'barberia-saturada' }),
      children: <div>Contenido sin ruptura</div>,
    });
    render(element);
    expect(screen.getByText('Contenido sin ruptura')).toBeTruthy();
  });

  it('reutiliza el último perfil conocido si /tenants/publico/:slug responde 429 después de haber cargado', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(sampleTenant), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 429 })),
    );

    await TenantLayout({
      params: Promise.resolve({ tenantSlug: 'el-rey-cache' }),
      children: <div>Primera carga</div>,
    });

    const element = await TenantLayout({
      params: Promise.resolve({ tenantSlug: 'el-rey-cache' }),
      children: <div>Segunda carga bajo 429</div>,
    });
    render(element);
    expect(screen.getByText('Segunda carga bajo 429')).toBeTruthy();
  });
});
