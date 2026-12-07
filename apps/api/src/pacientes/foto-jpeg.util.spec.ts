import { BadRequestException } from '@nestjs/common';
import { sanearJpeg } from './foto-jpeg.util';
import { crearJpeg } from '../../test/helpers/jpeg-fixture';

describe('sanearJpeg', () => {
  it('acepta un JPEG válido y conserva su estructura de imagen', () => {
    const limpio = sanearJpeg(crearJpeg());
    expect(limpio[0]).toBe(0xff);
    expect(limpio[1]).toBe(0xd8);
    expect(limpio.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    // DQT, SOF0, DHT y SOS siguen presentes
    for (const m of [0xdb, 0xc0, 0xc4, 0xda]) {
      expect(limpio.includes(Buffer.from([0xff, m]))).toBe(true);
    }
  });

  it('elimina EXIF/GPS, XMP y comentarios', () => {
    const sucio = crearJpeg({ metadatos: true });
    expect(sucio.includes(Buffer.from('GPSLatitude'))).toBe(true);
    const limpio = sanearJpeg(sucio);
    for (const secreto of [
      'Exif',
      'GPSLatitude',
      'Camera=Secreta',
      'xmpmeta',
      'autor-privado',
      'comentario-secreto',
    ]) {
      expect(limpio.includes(Buffer.from(secreto))).toBe(false);
    }
    expect(limpio.includes(Buffer.from([0xff, 0xe1]))).toBe(false);
    expect(limpio.includes(Buffer.from([0xff, 0xfe]))).toBe(false);
    expect(limpio.length).toBeLessThan(sucio.length);
  });

  it('descarta bytes sobrantes tras EOI', () => {
    const limpio = sanearJpeg(crearJpeg({ basura: true }));
    expect(limpio.includes(Buffer.from('DATOS-DESPUES-DE-EOI'))).toBe(false);
    expect(limpio.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });

  it.each([
    ['vacío', Buffer.alloc(0)],
    [
      'PNG con extensión falsa',
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    ],
    ['texto', Buffer.from('esto no es una imagen')],
    ['solo firma JPEG', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
  ])('rechaza %s con 400', (_n, buf) => {
    expect(() => sanearJpeg(buf)).toThrow(BadRequestException);
  });

  it('rechaza JPEG truncado (sin EOI ni cierre de datos)', () => {
    const jpeg = crearJpeg();
    expect(() => sanearJpeg(jpeg.subarray(0, jpeg.length - 2))).toThrow(
      BadRequestException,
    );
    expect(() => sanearJpeg(jpeg.subarray(0, 30))).toThrow(BadRequestException);
  });

  it('rechaza longitudes de segmento mentirosas', () => {
    const jpeg = crearJpeg();
    const roto = Buffer.from(jpeg);
    roto.writeUInt16BE(0xffff, 4); // longitud del APP0 fuera de rango
    expect(() => sanearJpeg(roto)).toThrow(BadRequestException);
  });

  it('nunca lanza algo distinto a BadRequest con bytes aleatorios tras la firma', () => {
    for (let i = 0; i < 200; i++) {
      const aleatorio = Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        Buffer.from(
          Array.from({ length: 80 }, () => Math.floor(Math.random() * 256)),
        ),
      ]);
      try {
        sanearJpeg(aleatorio);
      } catch (e) {
        expect(e).toBeInstanceOf(BadRequestException);
      }
    }
  });
});
