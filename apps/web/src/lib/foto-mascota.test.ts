import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOTO_MAX_BYTES,
  FotoNoLegibleError,
  calcularDimensiones,
  prepararFotoMascota,
} from './foto-mascota';

describe('calcularDimensiones', () => {
  it('reduce al máximo de 800 px conservando proporción', () => {
    expect(calcularDimensiones(4000, 3000)).toEqual({ ancho: 800, alto: 600 });
    expect(calcularDimensiones(1000, 4000)).toEqual({ ancho: 200, alto: 800 });
  });
  it('no amplía imágenes pequeñas', () => {
    expect(calcularDimensiones(300, 200)).toEqual({ ancho: 300, alto: 200 });
  });
});

describe('prepararFotoMascota', () => {
  const dibujar = vi.fn();
  let tamanos: number[];
  const calidades: number[] = [];
  const anchos: number[] = [];

  beforeEach(() => {
    dibujar.mockReset();
    calidades.length = 0;
    anchos.length = 0;
    tamanos = [];
    class ImagenGrande {
      naturalWidth = 4000;
      naturalHeight = 3000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(v: string) {
        if (v) queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', ImagenGrande);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: dibujar,
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      cb: BlobCallback,
      _tipo?: string,
      calidad?: number,
    ) {
      calidades.push(calidad as number);
      anchos.push(this.width);
      const size = tamanos.shift() ?? 1000;
      cb(new Blob([new Uint8Array(size)], { type: 'image/jpeg' }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reduce a 800 px y devuelve un JPEG <= 300 KB', async () => {
    const blob = await prepararFotoMascota(new File([new Uint8Array(10)], 'f.jpg', { type: 'image/jpeg' }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    expect(anchos[0]).toBe(800);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBeLessThanOrEqual(FOTO_MAX_BYTES);
  });

  it('baja la calidad hasta que pesa <= 300 KB', async () => {
    tamanos = [900_000, 500_000, 250_000];
    const blob = await prepararFotoMascota(new File([new Uint8Array(10)], 'f.jpg'));
    expect(blob.size).toBe(250_000);
    expect(calidades[0]).toBeCloseTo(0.85);
    expect(calidades[1]).toBeLessThan(calidades[0]);
    expect(calidades[2]).toBeLessThan(calidades[1]);
  });

  it('reduce dimensiones si ni con calidad mínima cabe', async () => {
    tamanos = Array(6).fill(900_000);
    tamanos.push(100_000);
    await prepararFotoMascota(new File([new Uint8Array(10)], 'f.jpg'));
    expect(anchos[anchos.length - 1]).toBeLessThan(800);
  });

  it('lanza FotoNoLegibleError con archivo vacío', async () => {
    await expect(prepararFotoMascota(new File([], 'vacia.jpg'))).rejects.toBeInstanceOf(FotoNoLegibleError);
  });

  it('lanza FotoNoLegibleError (p. ej. HEIC) si no se puede decodificar', async () => {
    class ImagenRota {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('Image', ImagenRota);
    await expect(
      prepararFotoMascota(new File([new Uint8Array(10)], 'f.heic', { type: 'image/heic' })),
    ).rejects.toThrow(/No se pudo leer la imagen/);
  });
});
