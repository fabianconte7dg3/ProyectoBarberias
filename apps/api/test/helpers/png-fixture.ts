import { deflateSync } from 'zlib';

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Bloque PNG con longitud y CRC correctos. */
export function bloquePng(tipo: string, datos: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([len, cuerpo, crc]);
}

export const FIRMA_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** PNG RGBA válido (con transparencia), sin decodificación real de píxeles. */
export function crearPng(
  opciones: {
    ancho?: number;
    alto?: number;
    bloquesExtra?: boolean;
    basura?: boolean;
    sinIend?: boolean;
    relleno?: number;
  } = {},
): Buffer {
  const ancho = opciones.ancho ?? 4;
  const alto = opciones.alto ?? 4;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; // profundidad
  ihdr[9] = 6; // RGBA
  const crudo = Buffer.alloc(alto * (1 + ancho * 4), 0x7f);
  const partes: Buffer[] = [FIRMA_PNG, bloquePng('IHDR', ihdr)];
  if (opciones.bloquesExtra) {
    partes.push(
      bloquePng('tEXt', Buffer.from('Author\0autor-privado')),
      bloquePng('eXIf', Buffer.from('GPSLatitude=8.98')),
      bloquePng('pHYs', Buffer.alloc(9)),
    );
  }
  partes.push(bloquePng('IDAT', deflateSync(crudo)));
  if (opciones.relleno) {
    partes.push(bloquePng('IDAT', Buffer.alloc(opciones.relleno, 0x22)));
  }
  if (!opciones.sinIend) partes.push(bloquePng('IEND', Buffer.alloc(0)));
  if (opciones.basura) partes.push(Buffer.from('DATOS-DESPUES-DE-IEND'));
  return Buffer.concat(partes);
}
