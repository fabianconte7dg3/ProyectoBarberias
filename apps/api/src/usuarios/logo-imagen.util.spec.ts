import { BadRequestException } from '@nestjs/common';
import {
  LOGO_MAX_BYTES,
  LOGO_MAX_DIMENSION,
  rutaLogoArchivo,
  sanearLogo,
  sanearPng,
} from './logo-imagen.util';
import { crearJpeg } from '../../test/helpers/jpeg-fixture';
import { bloquePng, crearPng, FIRMA_PNG } from '../../test/helpers/png-fixture';

function tiposDeBloque(png: Buffer): string[] {
  const tipos: string[] = [];
  let pos = 8;
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    tipos.push(png.subarray(pos + 4, pos + 8).toString('latin1'));
    pos += 12 + len;
  }
  return tipos;
}

describe('sanearLogo', () => {
  it('acepta un PNG válido y lo identifica por su firma', () => {
    const { imagen, tipo } = sanearLogo(crearPng());
    expect(tipo).toBe('image/png');
    expect(tiposDeBloque(imagen)).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('acepta un JPEG válido', () => {
    const { imagen, tipo } = sanearLogo(crearJpeg({ metadatos: true }));
    expect(tipo).toBe('image/jpeg');
    expect(imagen.includes(Buffer.from('GPSLatitude'))).toBe(false);
  });

  it('decide por los bytes, no por el nombre: un PNG pasa aunque se llame .jpg', () => {
    expect(sanearLogo(crearPng()).tipo).toBe('image/png');
  });

  it.each([
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['SVG con cabecera XML', Buffer.from('<?xml version="1.0"?><svg></svg>')],
    ['GIF', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')],
    [
      'WebP',
      Buffer.concat([
        Buffer.from('RIFF'),
        Buffer.from([4, 0, 0, 0]),
        Buffer.from('WEBPVP8 '),
      ]),
    ],
    ['HTML', Buffer.from('<html><script>alert(1)</script></html>')],
    ['vacío', Buffer.alloc(0)],
    ['texto corto', Buffer.from('hola')],
  ])('rechaza %s con 400', (_n, buf) => {
    expect(() => sanearLogo(buf)).toThrow(BadRequestException);
  });

  it('rechaza un JPEG con lado mayor al máximo del logo', () => {
    const jpeg = crearJpeg();
    // SOF0 de la fixture: alto y ancho en 16; los subimos por encima del límite
    const i = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
    const grande = Buffer.from(jpeg);
    grande.writeUInt16BE(LOGO_MAX_DIMENSION + 1, i + 5);
    expect(() => sanearLogo(grande)).toThrow(BadRequestException);
  });
});

describe('sanearPng', () => {
  it('conserva solo IHDR, PLTE, tRNS, IDAT e IEND y descarta metadatos', () => {
    const sucio = crearPng({ bloquesExtra: true });
    expect(sucio.includes(Buffer.from('GPSLatitude'))).toBe(true);
    const limpio = sanearPng(sucio);
    expect(tiposDeBloque(limpio)).toEqual(['IHDR', 'IDAT', 'IEND']);
    for (const secreto of ['autor-privado', 'GPSLatitude', 'tEXt', 'eXIf']) {
      expect(limpio.includes(Buffer.from(secreto))).toBe(false);
    }
    expect(limpio.length).toBeLessThan(sucio.length);
  });

  it('conserva la transparencia (tRNS) y la paleta de un PNG indexado', () => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = 8;
    ihdr[9] = 3;
    const png = Buffer.concat([
      FIRMA_PNG,
      bloquePng('IHDR', ihdr),
      bloquePng('gAMA', Buffer.alloc(4)),
      bloquePng('PLTE', Buffer.from([255, 0, 0, 0, 255, 0])),
      bloquePng('tRNS', Buffer.from([0, 255])),
      bloquePng('IDAT', Buffer.from([1, 2, 3])),
      bloquePng('IEND', Buffer.alloc(0)),
    ]);
    expect(tiposDeBloque(sanearPng(png))).toEqual([
      'IHDR',
      'PLTE',
      'tRNS',
      'IDAT',
      'IEND',
    ]);
  });

  it('descarta bytes sobrantes tras IEND', () => {
    const limpio = sanearPng(crearPng({ basura: true }));
    expect(limpio.includes(Buffer.from('DATOS-DESPUES-DE-IEND'))).toBe(false);
    expect(tiposDeBloque(limpio).at(-1)).toBe('IEND');
  });

  it('rechaza PNG truncado, sin IEND o con CRC alterado', () => {
    const png = crearPng();
    expect(() => sanearPng(png.subarray(0, png.length - 5))).toThrow(
      BadRequestException,
    );
    expect(() => sanearPng(crearPng({ sinIend: true }))).toThrow(
      BadRequestException,
    );
    const corrupto = Buffer.from(png);
    corrupto[20] ^= 0xff; // dentro de IHDR
    expect(() => sanearPng(corrupto)).toThrow(BadRequestException);
  });

  it('rechaza dimensiones fuera de rango o en cero', () => {
    expect(() =>
      sanearPng(crearPng({ ancho: LOGO_MAX_DIMENSION + 1 })),
    ).toThrow(BadRequestException);
    const cero = crearPng();
    cero.writeUInt32BE(0, 16);
    expect(() => sanearPng(cero)).toThrow(BadRequestException);
  });

  it('rechaza un bloque crítico desconocido y los bloques fuera de orden', () => {
    const base = crearPng();
    const iend = bloquePng('IEND', Buffer.alloc(0));
    const sinIend = base.subarray(0, base.length - iend.length);
    expect(() =>
      sanearPng(
        Buffer.concat([sinIend, bloquePng('ABCD', Buffer.alloc(1)), iend]),
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      sanearPng(
        Buffer.concat([
          sinIend,
          bloquePng('tRNS', Buffer.from([0, 0])),
          bloquePng('IDAT', Buffer.from([1])),
          iend,
        ]),
      ),
    ).toThrow(BadRequestException);
  });

  it('rechaza una imagen que pesa más de 300 KB', () => {
    const grande = crearPng({ relleno: LOGO_MAX_BYTES });
    expect(() => sanearPng(grande)).toThrow(BadRequestException);
  });
});

describe('rutaLogoArchivo', () => {
  it('lleva el slug codificado y la fecha como versión', () => {
    expect(rutaLogoArchivo('mi-negocio', new Date(1700000000000))).toBe(
      '/tenants/publico/mi-negocio/logo?v=1700000000000',
    );
  });
});
