import { BadRequestException } from '@nestjs/common';

export const FOTO_MAX_BYTES = 300 * 1024;
const MAX_DIMENSION = 2000;

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;

/** Marcadores SOF soportados: baseline (C0), extended (C1), progressive (C2). */
const SOF_SOPORTADOS = new Set([0xc0, 0xc1, 0xc2]);

/** Segmentos de aplicación que se conservan (JFIF=E0, Adobe=EE: afectan la decodificación). */
const APP_CONSERVADOS = new Set([0xe0, 0xee]);

function invalido(motivo: string): never {
  throw new BadRequestException(`La imagen no es un JPEG válido: ${motivo}.`);
}

/**
 * Valida la estructura de un JPEG a nivel de bytes (sin fiarse del mime declarado)
 * y devuelve una copia limpia SIN segmentos de metadatos (EXIF/GPS, XMP, ICC,
 * comentarios, miniaturas) ni bytes sobrantes tras EOI.
 * `maxDimension` acota el lado mayor (por defecto 2000 px, el de las fotos).
 */
export function sanearJpeg(
  input: Buffer,
  maxDimension: number = MAX_DIMENSION,
): Buffer {
  if (!Buffer.isBuffer(input) || input.length < 4) {
    invalido('archivo vacío o demasiado pequeño');
  }
  if (input[0] !== 0xff || input[1] !== SOI) {
    invalido('no empieza con la firma JPEG');
  }

  const partes: Buffer[] = [Buffer.from([0xff, SOI])];
  let pos = 2;
  let sofVisto = false;
  let scans = 0;
  let terminado = false;

  while (pos < input.length && !terminado) {
    if (input[pos] !== 0xff) invalido('estructura de segmentos corrupta');
    // Bytes de relleno 0xFF
    while (pos < input.length && input[pos] === 0xff) pos++;
    if (pos >= input.length) invalido('archivo truncado');
    const marcador = input[pos];
    pos++;

    if (
      marcador === 0x00 ||
      marcador === SOI ||
      (marcador >= 0xd0 && marcador <= 0xd7)
    ) {
      invalido('marcador inesperado');
    }

    if (marcador === EOI) {
      terminado = true;
      break;
    }

    if (pos + 2 > input.length) invalido('archivo truncado');
    const longitud = input.readUInt16BE(pos);
    if (longitud < 2 || pos + longitud > input.length) {
      invalido('longitud de segmento inválida');
    }
    const cuerpo = input.subarray(pos, pos + longitud);
    pos += longitud;

    if (SOF_SOPORTADOS.has(marcador)) {
      if (sofVisto) invalido('cabecera de imagen duplicada');
      if (longitud < 8) invalido('cabecera de imagen inválida');
      const precision = cuerpo[2];
      const alto = cuerpo.readUInt16BE(3);
      const ancho = cuerpo.readUInt16BE(5);
      const componentes = cuerpo[7];
      if (precision !== 8) invalido('precisión no soportada');
      if (
        alto === 0 ||
        ancho === 0 ||
        alto > maxDimension ||
        ancho > maxDimension
      ) {
        invalido('dimensiones fuera de rango');
      }
      if (
        ![1, 3, 4].includes(componentes) ||
        longitud !== 8 + componentes * 3
      ) {
        invalido('componentes inválidos');
      }
      sofVisto = true;
      partes.push(Buffer.from([0xff, marcador]), cuerpo);
      continue;
    }

    if (
      marcador >= 0xc3 &&
      marcador <= 0xcf &&
      marcador !== 0xc4 &&
      marcador !== 0xc8 &&
      marcador !== 0xcc
    ) {
      invalido('tipo de compresión JPEG no soportado');
    }

    if (marcador === SOS) {
      if (!sofVisto) invalido('datos de imagen sin cabecera');
      const nComp = cuerpo[2];
      if (!nComp || longitud !== 6 + nComp * 2)
        invalido('segmento de escaneo inválido');
      partes.push(Buffer.from([0xff, marcador]), cuerpo);
      // Datos entrópicos: hasta el siguiente marcador real (no 00 ni RSTn)
      const inicio = pos;
      while (pos < input.length) {
        if (input[pos] === 0xff) {
          const sig = input[pos + 1];
          if (sig === undefined) invalido('archivo truncado');
          if (sig === 0x00 || (sig >= 0xd0 && sig <= 0xd7)) {
            pos += 2;
            continue;
          }
          if (sig === 0xff) {
            pos += 1;
            continue;
          }
          break;
        }
        pos++;
      }
      if (pos >= input.length) invalido('archivo truncado');
      if (pos === inicio) invalido('escaneo vacío');
      partes.push(input.subarray(inicio, pos));
      scans++;
      continue;
    }

    if (marcador >= 0xe0 && marcador <= 0xef) {
      if (APP_CONSERVADOS.has(marcador)) {
        partes.push(Buffer.from([0xff, marcador]), cuerpo);
      }
      continue; // EXIF/GPS (E1), ICC (E2), XMP (E1), etc. descartados
    }
    if (marcador === 0xfe) continue; // comentario descartado

    // DQT, DHT, DRI, DNL y otros segmentos estructurales se conservan
    partes.push(Buffer.from([0xff, marcador]), cuerpo);
  }

  if (!terminado) invalido('falta el marcador de fin de imagen');
  if (!sofVisto || scans === 0) invalido('no contiene datos de imagen');

  partes.push(Buffer.from([0xff, EOI]));
  const salida = Buffer.concat(partes);
  if (salida.length > FOTO_MAX_BYTES) {
    throw new BadRequestException('La imagen supera el máximo de 300 KB.');
  }
  return salida;
}
