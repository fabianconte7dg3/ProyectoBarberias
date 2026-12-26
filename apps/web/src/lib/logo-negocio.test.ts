import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOGO_MAX_BYTES,
  LogoNoValidoError,
  esTipoLogoAceptado,
  prepararLogo,
  resolverLogoUrl,
} from './logo-negocio';
import { API_URL } from './api';

describe('resolverLogoUrl', () => {
  it('completa la ruta de la API con su URL pública', () => {
    expect(resolverLogoUrl('/tenants/publico/demo/logo?v=1')).toBe(`${API_URL}/tenants/publico/demo/logo?v=1`);
  });
  it('deja intactos los enlaces externos y los vacíos', () => {
    expect(resolverLogoUrl('https://cdn.example/l.png')).toBe('https://cdn.example/l.png');
    expect(resolverLogoUrl(null)).toBeNull();
    expect(resolverLogoUrl('')).toBeNull();
  });
  it('no trata una URL sin esquema (//host) como ruta de la API', () => {
    expect(resolverLogoUrl('//otro.example/x.png')).toBe('//otro.example/x.png');
  });
});

describe('esTipoLogoAceptado', () => {
  it('acepta PNG y JPEG; rechaza SVG, GIF y WebP', () => {
    expect(esTipoLogoAceptado({ type: 'image/png', name: 'a.png' })).toBe(true);
    expect(esTipoLogoAceptado({ type: 'image/jpeg', name: 'a.jpg' })).toBe(true);
    for (const type of ['image/svg+xml', 'image/gif', 'image/webp']) {
      expect(esTipoLogoAceptado({ type, name: 'a.png' })).toBe(false);
    }
  });
  it('sin tipo declarado decide por extensión', () => {
    expect(esTipoLogoAceptado({ type: '', name: 'LOGO.JPEG' })).toBe(true);
    expect(esTipoLogoAceptado({ type: '', name: 'logo.svg' })).toBe(false);
  });
});

describe('prepararLogo', () => {
  const tipos: string[] = [];
  const anchos: number[] = [];
  let tamanos: number[];
  let alfaMinimo: number;

  beforeEach(() => {
    tipos.length = 0;
    anchos.length = 0;
    tamanos = [];
    alfaMinimo = 255;
    class Imagen {
      naturalWidth = 2000;
      naturalHeight = 1000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(v: string) {
        if (v) queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', Imagen);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, alfaMinimo]) }),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      cb: BlobCallback,
      tipo?: string,
    ) {
      tipos.push(tipo as string);
      anchos.push(this.width);
      cb(new Blob([new Uint8Array(tamanos.shift() ?? 1000)], { type: tipo }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const archivo = (nombre = 'logo.png', type = 'image/png') => new File([new Uint8Array(10)], nombre, { type });

  it('reduce a 512 px y, sin transparencia, devuelve JPEG', async () => {
    const { blob, nombre } = await prepararLogo(archivo());
    expect(anchos[0]).toBe(512);
    expect(tipos[0]).toBe('image/jpeg');
    expect(blob.size).toBeLessThanOrEqual(LOGO_MAX_BYTES);
    expect(nombre).toBe('logo.jpg');
  });

  it('con transparencia conserva PNG', async () => {
    alfaMinimo = 0;
    const { blob, nombre } = await prepararLogo(archivo());
    expect(tipos).toEqual(['image/png']);
    expect(blob.type).toBe('image/png');
    expect(nombre).toBe('logo.png');
  });

  it('un PNG transparente demasiado pesado se reduce de tamaño y reintenta', async () => {
    alfaMinimo = 0;
    tamanos = [900_000, 100_000];
    await prepararLogo(archivo());
    expect(anchos[1]).toBeLessThan(anchos[0]);
  });

  it('rechaza SVG, vacío y tipos no válidos sin procesar nada', async () => {
    await expect(prepararLogo(archivo('l.svg', 'image/svg+xml'))).rejects.toBeInstanceOf(LogoNoValidoError);
    await expect(prepararLogo(archivo('l.gif', 'image/gif'))).rejects.toThrow(/PNG o JPG/);
    await expect(prepararLogo(new File([], 'v.png', { type: 'image/png' }))).rejects.toBeInstanceOf(
      LogoNoValidoError,
    );
    expect(tipos).toHaveLength(0);
  });

  it('error claro si no se puede decodificar', async () => {
    class Rota {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('Image', Rota);
    await expect(prepararLogo(archivo())).rejects.toThrow(/No se pudo leer la imagen/);
  });

  it('falla con mensaje claro si ni reducido cabe en 300 KB', async () => {
    tamanos = Array(40).fill(900_000);
    await expect(prepararLogo(archivo())).rejects.toThrow(/demasiado pesado/);
  });
});
