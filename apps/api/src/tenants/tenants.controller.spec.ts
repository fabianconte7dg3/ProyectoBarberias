import { NotFoundException, StreamableFile } from '@nestjs/common';
import { TenantsController } from './tenants.controller';
import { TenantsService } from './tenants.service';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';

describe('TenantsController logo público', () => {
  let controller: TenantsController;
  let service: { obtenerLogoPublico: jest.Mock };
  let res: { setHeader: jest.Mock; status: jest.Mock };

  const logo = {
    imagen: Buffer.from([1, 2, 3]),
    tipo: 'image/png',
    actualizadoAt: new Date(1700000000000),
  };

  beforeEach(() => {
    service = { obtenerLogoPublico: jest.fn() };
    controller = new TenantsController(service as unknown as TenantsService);
    res = { setHeader: jest.fn(), status: jest.fn() };
  });

  const cabeceras = () =>
    Object.fromEntries(res.setHeader.mock.calls as [string, string][]);

  it('es una ruta pública (sin sesión)', () => {
    const fn = Object.getOwnPropertyDescriptor(
      TenantsController.prototype,
      'obtenerLogo',
    )?.value as object;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, fn)).toBe(true);
  });

  it('devuelve los bytes con tipo, nosniff, CORP cross-origin y caché con ETag', async () => {
    service.obtenerLogoPublico.mockResolvedValue(logo);
    const out = await controller.obtenerLogo('demo', undefined, res as never);
    expect(out).toBeInstanceOf(StreamableFile);
    const h = cabeceras();
    expect(h['Content-Type']).toBe('image/png');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Cross-Origin-Resource-Policy']).toBe('cross-origin');
    expect(h['Cache-Control']).toMatch(/^public, /);
    expect(h['ETag']).toBeDefined();
    expect(service.obtenerLogoPublico).toHaveBeenCalledWith('demo');
  });

  it('responde 304 sin cuerpo si el ETag coincide', async () => {
    service.obtenerLogoPublico.mockResolvedValue(logo);
    const primero = await controller.obtenerLogo(
      'demo',
      undefined,
      res as never,
    );
    expect(primero).toBeDefined();
    const etag = cabeceras()['ETag'];

    res = { setHeader: jest.fn(), status: jest.fn() };
    const out = await controller.obtenerLogo('demo', etag, res as never);
    expect(out).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(304);
  });

  it('404 sin caché si el negocio no tiene logo, conservando nosniff y CORP', async () => {
    service.obtenerLogoPublico.mockResolvedValue(null);
    await expect(
      controller.obtenerLogo('demo', undefined, res as never),
    ).rejects.toThrow(NotFoundException);
    const h = cabeceras();
    expect(h['Cache-Control']).toBe('no-store');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Cross-Origin-Resource-Policy']).toBe('cross-origin');
  });
});
