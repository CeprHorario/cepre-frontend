/** Capturas de parte: se aceptan PNG, JPG o WebP y se suben siempre como PNG real. */
export const CAPTURE_MAX_BYTES = 10 * 1024 * 1024;
export const CAPTURE_MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const CAPTURE_MAX_SIDE = 4096;
export const CAPTURE_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

/** Nombre que el backend acepta: sin paréntesis ni símbolos, terminado en .png. */
export function safeCaptureName(name: string): string {
  let base = name
    .normalize('NFC')
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .replace(/[^\p{L}\p{N} _.-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^[\s._-]+|[\s._-]+$/g, '');
  if (!base) base = 'captura';
  while (new TextEncoder().encode(`${base}.png`).length > 180) base = base.slice(0, -1);
  return `${base}.png`;
}

/**
 * Recodifica la imagen en un canvas. Así una captura guardada como .png pero que en realidad
 * es JPG o WebP (o un PNG con perfiles de color o paleta que el servidor no admite) llega como
 * PNG de 8 bits sin entrelazado, que es lo que valida el backend.
 */
export async function toCapturePng(file: File): Promise<File> {
  if (file.size > CAPTURE_MAX_INPUT_BYTES) throw new Error('La imagen supera 25 MiB.');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('No se pudo leer la imagen. Usa una captura PNG, JPG o WebP.'); }
  try {
    if (bitmap.width > CAPTURE_MAX_SIDE || bitmap.height > CAPTURE_MAX_SIDE) throw new Error(`La imagen debe tener como máximo ${CAPTURE_MAX_SIDE} px por eje.`);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no pudo preparar la imagen.');
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('El navegador no pudo convertir la imagen a PNG.');
    if (blob.size > CAPTURE_MAX_BYTES) throw new Error('Convertida a PNG supera 10 MiB. Recorta la captura o reduce su tamaño.');
    return new File([blob], safeCaptureName(file.name), { type: 'image/png', lastModified: file.lastModified });
  } finally { bitmap.close(); }
}
