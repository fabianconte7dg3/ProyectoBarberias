export const FOTO_MAX_LADO = 800;
export const FOTO_MAX_BYTES = 300 * 1024;

export class FotoNoLegibleError extends Error {
  constructor(message = 'No se pudo leer la imagen. Usa una foto JPEG o PNG (las HEIC no son compatibles en este navegador).') {
    super(message);
    this.name = 'FotoNoLegibleError';
  }
}

/** Calcula el tamaño destino: máximo `max` px en el lado mayor, sin ampliar. */
export function calcularDimensiones(ancho: number, alto: number, max = FOTO_MAX_LADO) {
  const escala = Math.min(1, max / Math.max(ancho, alto));
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  };
}

export type Fuente = { source: CanvasImageSource; ancho: number; alto: number; cerrar: () => void };

/**
 * Decodifica una sola vez y conserva solo la versión reducida: un bitmap completo
 * de una foto de 12-48 MP agotaría la memoria en teléfonos modestos.
 * `<img>` aplica la orientación EXIF por defecto, también en Safari.
 */
export async function decodificar(file: File, maxLado = FOTO_MAX_LADO): Promise<Fuente> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new FotoNoLegibleError());
      el.src = url;
    });
    const dim = calcularDimensiones(img.naturalWidth, img.naturalHeight, maxLado);
    const canvas = document.createElement('canvas');
    canvas.width = dim.ancho;
    canvas.height = dim.alto;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new FotoNoLegibleError('Tu navegador no puede procesar la imagen.');
    ctx.drawImage(img, 0, 0, dim.ancho, dim.alto);
    img.src = '';
    return {
      source: canvas,
      ancho: dim.ancho,
      alto: dim.alto,
      cerrar: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasABlob(canvas: HTMLCanvasElement, calidad: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', calidad));
}

/**
 * Respeta la orientación EXIF, reduce a máx 800 px de lado, recodifica a JPEG
 * (lo que además descarta todos los metadatos) y baja la calidad hasta pesar <= 300 KB.
 */
export async function prepararFotoMascota(file: File): Promise<Blob> {
  if (!file || file.size === 0) throw new FotoNoLegibleError();

  let fuente: Fuente;
  try {
    fuente = await decodificar(file);
  } catch (err) {
    throw err instanceof FotoNoLegibleError ? err : new FotoNoLegibleError();
  }

  try {
    if (!fuente.ancho || !fuente.alto) throw new FotoNoLegibleError();
    let { ancho, alto } = calcularDimensiones(fuente.ancho, fuente.alto);

    for (let intento = 0; intento < 4; intento++) {
      const canvas = document.createElement('canvas');
      canvas.width = ancho;
      canvas.height = alto;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new FotoNoLegibleError('Tu navegador no puede procesar la imagen.');
      ctx.fillStyle = '#ffffff'; // los PNG transparentes no deben quedar negros en JPEG
      ctx.fillRect(0, 0, ancho, alto);
      ctx.drawImage(fuente.source, 0, 0, ancho, alto);

      try {
        for (let calidad = 0.85; calidad >= 0.3; calidad -= 0.1) {
          const blob = await canvasABlob(canvas, calidad);
          if (!blob) throw new FotoNoLegibleError('No se pudo procesar la imagen.');
          if (blob.type !== 'image/jpeg') {
            throw new FotoNoLegibleError('Tu navegador no puede generar imágenes JPEG.');
          }
          if (blob.size <= FOTO_MAX_BYTES) return blob;
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      // Aun con calidad mínima pesa de más: reducir dimensiones y reintentar
      ancho = Math.max(1, Math.round(ancho * 0.8));
      alto = Math.max(1, Math.round(alto * 0.8));
    }
    throw new FotoNoLegibleError('La imagen es demasiado pesada incluso reducida. Prueba con otra foto.');
  } finally {
    fuente.cerrar();
  }
}
