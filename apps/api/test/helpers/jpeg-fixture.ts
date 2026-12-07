/** Construye un JPEG estructuralmente válido (sin decodificación real) para pruebas. */
export function segmento(marcador: number, cuerpo: Buffer): Buffer {
  const len = Buffer.alloc(2);
  len.writeUInt16BE(cuerpo.length + 2);
  return Buffer.concat([Buffer.from([0xff, marcador]), len, cuerpo]);
}

export const EXIF_GPS = Buffer.concat([
  Buffer.from('Exif\0\0'),
  Buffer.from('GPSLatitude=8.98;GPSLongitude=-79.51;Camera=Secreta'),
]);
export const XMP = Buffer.from(
  'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>autor-privado</x:xmpmeta>',
);

export function crearJpeg(
  opciones: { metadatos?: boolean; relleno?: number; basura?: boolean } = {},
): Buffer {
  const partes: Buffer[] = [Buffer.from([0xff, 0xd8])];
  partes.push(segmento(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')));
  if (opciones.metadatos) {
    partes.push(segmento(0xe1, EXIF_GPS));
    partes.push(segmento(0xe1, XMP));
    partes.push(segmento(0xfe, Buffer.from('comentario-secreto')));
  }
  partes.push(
    segmento(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 8)])),
  );
  // SOF0: precisión 8, 16x16, 1 componente
  partes.push(segmento(0xc0, Buffer.from([8, 0, 16, 0, 16, 1, 1, 0x11, 0])));
  partes.push(
    segmento(
      0xc4,
      Buffer.concat([
        Buffer.from([0x00]),
        Buffer.alloc(16, 0),
        Buffer.from([0]),
      ]),
    ),
  );
  partes.push(segmento(0xda, Buffer.from([1, 1, 0, 0, 63, 0])));
  // datos entrópicos con byte stuffing y un RST
  const entropia = Buffer.concat([
    Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]),
    Buffer.alloc(opciones.relleno ?? 0, 0x11),
  ]);
  partes.push(entropia);
  partes.push(Buffer.from([0xff, 0xd9]));
  if (opciones.basura) partes.push(Buffer.from('DATOS-DESPUES-DE-EOI'));
  return Buffer.concat(partes);
}
