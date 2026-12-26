import { BadRequestException } from '@nestjs/common';
import { FOTO_MAX_BYTES, sanearJpeg } from '../pacientes/foto-jpeg.util';

export const LOGO_MAX_BYTES = FOTO_MAX_BYTES;
export const LOGO_MAX_DIMENSION = 1024;

export type LogoTipo = 'image/jpeg' | 'image/png';

const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Bloques PNG que se conservan; el resto (texto, EXIF, perfiles, etc.) se descarta. */
const BLOQUES_CONSERVADOS = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);

/** Profundidades de bit válidas por tipo de color PNG. */
const PROFUNDIDADES: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(...partes: Buffer[]): number {
  let c = 0xffffffff;
  for (const parte of partes) {
    for (const byte of parte) c = TABLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngInvalido(motivo: string): never {
  throw new BadRequestException(`La imagen no es un PNG válido: ${motivo}.`);
}

/**
 * Valida un PNG a nivel de bytes y devuelve una copia que conserva solo los
 * bloques necesarios para mostrarlo (IHDR, PLTE, tRNS, IDAT, IEND), sin
 * metadatos ni bytes sobrantes tras IEND.
 */
export function sanearPng(
  input: Buffer,
  maxDimension: number = LOGO_MAX_DIMENSION,
): Buffer {
  if (!Buffer.isBuffer(input) || input.length < FIRMA_PNG.length + 12) {
    pngInvalido('archivo vacío o demasiado pequeño');
  }
  if (!input.subarray(0, 8).equals(FIRMA_PNG)) {
    pngInvalido('no empieza con la firma PNG');
  }

  const partes: Buffer[] = [FIRMA_PNG];
  let pos = 8;
  let primero = true;
  let colorTipo = -1;
  let paletaVista = false;
  let datosVistos = false;
  let datosTerminados = false;
  let terminado = false;

  while (pos < input.length && !terminado) {
    if (pos + 12 > input.length) pngInvalido('archivo truncado');
    const longitud = input.readUInt32BE(pos);
    if (longitud > 0x7fffffff || pos + 12 + longitud > input.length) {
      pngInvalido('longitud de bloque inválida');
    }
    const tipoBuf = input.subarray(pos + 4, pos + 8);
    const tipo = tipoBuf.toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(tipo)) pngInvalido('bloque con nombre inválido');
    const datos = input.subarray(pos + 8, pos + 8 + longitud);
    const crc = input.readUInt32BE(pos + 8 + longitud);
    if (crc32(tipoBuf, datos) !== crc) pngInvalido('bloque corrupto');
    const bloque = input.subarray(pos, pos + 12 + longitud);
    pos += 12 + longitud;

    if (primero) {
      if (tipo !== 'IHDR' || longitud !== 13) {
        pngInvalido('falta la cabecera de imagen');
      }
      const ancho = datos.readUInt32BE(0);
      const alto = datos.readUInt32BE(4);
      const profundidad = datos[8];
      colorTipo = datos[9];
      if (!ancho || !alto || ancho > maxDimension || alto > maxDimension) {
        pngInvalido('dimensiones fuera de rango');
      }
      if (!PROFUNDIDADES[colorTipo]?.includes(profundidad)) {
        pngInvalido('formato de color no soportado');
      }
      if (datos[10] !== 0 || datos[11] !== 0 || datos[12] > 1) {
        pngInvalido('compresión o entrelazado no soportados');
      }
      primero = false;
      partes.push(bloque);
      continue;
    }

    // Un bloque crítico (primera letra mayúscula) desconocido no se puede ignorar.
    const critico = tipo.charCodeAt(0) < 0x61;
    if (!BLOQUES_CONSERVADOS.has(tipo)) {
      if (critico) pngInvalido('contiene un bloque no soportado');
      continue;
    }

    switch (tipo) {
      case 'IHDR':
        pngInvalido('cabecera de imagen duplicada');
        break;
      case 'PLTE':
        if (paletaVista || datosVistos) pngInvalido('paleta mal ubicada');
        if (colorTipo === 0 || colorTipo === 4) {
          pngInvalido('paleta no permitida');
        }
        if (longitud === 0 || longitud % 3 !== 0 || longitud > 768) {
          pngInvalido('paleta inválida');
        }
        paletaVista = true;
        break;
      case 'tRNS':
        if (datosVistos) pngInvalido('transparencia mal ubicada');
        if (colorTipo === 4 || colorTipo === 6) {
          pngInvalido('transparencia no permitida');
        }
        break;
      case 'IDAT':
        if (datosTerminados) pngInvalido('datos de imagen no contiguos');
        if (colorTipo === 3 && !paletaVista) pngInvalido('falta la paleta');
        datosVistos = true;
        break;
      case 'IEND':
        if (longitud !== 0) pngInvalido('cierre inválido');
        if (!datosVistos) pngInvalido('no contiene datos de imagen');
        terminado = true;
        break;
    }
    if (tipo !== 'IDAT' && datosVistos) datosTerminados = true;
    partes.push(bloque);
  }

  if (!terminado) pngInvalido('falta el bloque de cierre');

  const salida = Buffer.concat(partes);
  if (salida.length > LOGO_MAX_BYTES) {
    throw new BadRequestException('El logo supera el máximo de 300 KB.');
  }
  return salida;
}

/**
 * Detecta el formato por la firma real de los bytes (nunca por el mime o la
 * extensión declarados) y devuelve una copia saneada. Solo JPEG y PNG: SVG,
 * GIF y WebP se rechazan.
 */
export function sanearLogo(input: Buffer): { imagen: Buffer; tipo: LogoTipo } {
  if (Buffer.isBuffer(input) && input.length >= 8) {
    if (input.subarray(0, 8).equals(FIRMA_PNG)) {
      return { imagen: sanearPng(input), tipo: 'image/png' };
    }
    if (input[0] === 0xff && input[1] === 0xd8) {
      const imagen = sanearJpeg(input, LOGO_MAX_DIMENSION);
      if (imagen.length > LOGO_MAX_BYTES) {
        throw new BadRequestException('El logo supera el máximo de 300 KB.');
      }
      return { imagen, tipo: 'image/jpeg' };
    }
  }
  throw new BadRequestException(
    'Formato de logo no válido. Usa una imagen PNG o JPG.',
  );
}

/**
 * Ruta (relativa a la API) del logo subido, con la fecha de actualización como
 * versión para romper la caché del navegador al cambiarlo. La web la completa
 * con la URL pública de la API.
 */
export function rutaLogoArchivo(slug: string, actualizadoAt: Date): string {
  return `/tenants/publico/${encodeURIComponent(slug)}/logo?v=${actualizadoAt.getTime()}`;
}
