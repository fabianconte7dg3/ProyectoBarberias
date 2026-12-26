import { API_URL } from '@/lib/api';
import { calcularDimensiones, decodificar, type Fuente } from '@/lib/foto-mascota';

export const LOGO_MAX_LADO = 512;
export const LOGO_MAX_BYTES = 300 * 1024;

export class LogoNoValidoError extends Error {
  constructor(message = 'El logo debe ser una imagen PNG o JPG.') {
    super(message);
    this.name = 'LogoNoValidoError';
  }
}

const TIPOS_ACEPTADOS = new Set(['image/png', 'image/jpeg']);
const EXTENSION = /\.(png|jpe?g)$/i;

/**
 * El archivo debe ser PNG o JPG (por tipo declarado o, si el navegador no lo da, por
 * extensión). SVG, GIF y WebP se rechazan; el servidor vuelve a validar los bytes reales.
 */
export function esTipoLogoAceptado(file: Pick<File, 'type' | 'name'>): boolean {
  if (file.type) return TIPOS_ACEPTADOS.has(file.type);
  return EXTENSION.test(file.name);
}

/**
 * La API devuelve el logo subido como ruta relativa (`/tenants/publico/<slug>/logo?v=…`);
 * se completa con la URL pública de la API. Los enlaces externos (https://…) no se tocan.
 */
export function resolverLogoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return `${API_URL}${url}`;
  return url;
}

function tieneTransparencia(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

function canvasABlob(canvas: HTMLCanvasElement, tipo: string, calidad?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, tipo, calidad));
}

function dibujar(fuente: Fuente, ancho: number, alto: number, fondoBlanco: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new LogoNoValidoError('Tu navegador no puede procesar la imagen.');
  if (fondoBlanco) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ancho, alto);
  }
  ctx.drawImage(fuente.source, 0, 0, ancho, alto);
  return canvas;
}

export interface LogoPreparado {
  blob: Blob;
  nombre: string;
}

/**
 * Reduce el logo a un máximo de 512 px de lado mayor. Si tiene transparencia se
 * recodifica como PNG (para no perderla); si no, como JPEG ajustando la calidad.
 * Recodificar descarta además cualquier metadato. Devuelve siempre <= 300 KB.
 */
export async function prepararLogo(file: File): Promise<LogoPreparado> {
  if (!file || file.size === 0) throw new LogoNoValidoError('El archivo está vacío.');
  if (!esTipoLogoAceptado(file)) throw new LogoNoValidoError();

  let fuente: Fuente;
  try {
    fuente = await decodificar(file, LOGO_MAX_LADO);
  } catch {
    throw new LogoNoValidoError('No se pudo leer la imagen. Usa un archivo PNG o JPG válido.');
  }

  try {
    if (!fuente.ancho || !fuente.alto) throw new LogoNoValidoError('No se pudo leer la imagen.');
    let { ancho, alto } = calcularDimensiones(fuente.ancho, fuente.alto, LOGO_MAX_LADO);

    const muestra = dibujar(fuente, ancho, alto, false);
    const conTransparencia = tieneTransparencia(muestra);
    muestra.width = 0;
    muestra.height = 0;

    for (let intento = 0; intento < 4; intento++) {
      const canvas = dibujar(fuente, ancho, alto, !conTransparencia);
      try {
        if (conTransparencia) {
          const blob = await canvasABlob(canvas, 'image/png');
          if (!blob) throw new LogoNoValidoError('No se pudo procesar la imagen.');
          if (blob.size <= LOGO_MAX_BYTES) return { blob, nombre: 'logo.png' };
        } else {
          for (let calidad = 0.9; calidad >= 0.4; calidad -= 0.1) {
            const blob = await canvasABlob(canvas, 'image/jpeg', calidad);
            if (!blob) throw new LogoNoValidoError('No se pudo procesar la imagen.');
            if (blob.type !== 'image/jpeg') {
              throw new LogoNoValidoError('Tu navegador no puede generar imágenes JPEG.');
            }
            if (blob.size <= LOGO_MAX_BYTES) return { blob, nombre: 'logo.jpg' };
          }
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      ancho = Math.max(1, Math.round(ancho * 0.8));
      alto = Math.max(1, Math.round(alto * 0.8));
    }
    throw new LogoNoValidoError('El logo es demasiado pesado incluso reducido. Prueba con una imagen más simple.');
  } finally {
    fuente.cerrar();
  }
}
