/** Capturas de parte: cualquier imagen menos GIF (archivo, arrastre o pegado), convertida a WebP en el navegador. */
export const CAPTURE_MAX_BYTES = 10 * 1024 * 1024;
export const CAPTURE_MAX_INPUT_BYTES = 25 * 1024 * 1024;
/** Lado mayor con que se sube la captura: legible como pantalla Full HD y mucho más liviana. */
export const CAPTURE_MAX_SIDE = 1920;
/** Lado mayor que se acepta de entrada; las más grandes se reducen a CAPTURE_MAX_SIDE. */
export const CAPTURE_MAX_INPUT_SIDE = 8192;
export const CAPTURE_ACCEPT = 'image/*';
export const CAPTURE_WEBP_QUALITY = 0.82;
/** Si la captura aún pesa más que esto, se recodifica con CAPTURE_WEBP_FALLBACK_QUALITY. */
export const CAPTURE_TARGET_BYTES = 800 * 1024;
export const CAPTURE_WEBP_FALLBACK_QUALITY = 0.7;

/** Tamaño de salida: conserva la proporción y nunca agranda la imagen. */
export function captureSize(width: number, height: number, max = CAPTURE_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'bmp' | 'heic' | 'avif' | 'svg' | 'pdf' | 'unknown';
/** Formatos que el navegador decodifica y se convierten a WebP. GIF queda fuera por decisión del proceso. */
const CONVERTIBLE: ReadonlySet<ImageFormat> = new Set(['png', 'jpeg', 'webp', 'bmp', 'avif']);

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));

/** Formato real por los primeros bytes; la extensión y el MIME del archivo pueden mentir. */
export function detectImageFormat(bytes: Uint8Array): ImageFormat {
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'webp';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return 'gif';
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === 'BM') return 'bmp';
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === '%PDF') return 'pdf';
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0; // BOM UTF-8
  const text = ascii(bytes, start, Math.min(bytes.length, start + 256)).trimStart().toLowerCase();
  if (text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))) return 'svg';
  return 'unknown';
}

/** Motivo legible por el que un formato no se puede usar como captura. */
function unsupported(format: ImageFormat): string {
  if (format === 'gif') return 'No se aceptan GIF. Usa una captura de pantalla (PNG, JPG o WebP).';
  if (format === 'heic') return 'La imagen está en formato HEIC (iPhone). Expórtala o compártela como JPG o PNG.';
  if (format === 'svg') return 'Un SVG no es una captura. Usa una imagen PNG, JPG o WebP.';
  if (format === 'pdf') return 'Es un PDF, no una imagen. Toma una captura de pantalla de la clase.';
  return 'El archivo no es una imagen. Usa una captura PNG, JPG o WebP.';
}

/** Nombre que el backend acepta: sin paréntesis ni símbolos, con la extensión del formato subido. */
export function safeCaptureName(name: string, extension: 'webp' | 'png' = 'webp'): string {
  let base = name
    .normalize('NFC')
    .replace(/\.(png|jpe?g|webp|gif|bmp|avif|tiff?|heic)$/i, '')
    .replace(/[^\p{L}\p{N} _.-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^[\s._-]+|[\s._-]+$/g, '');
  if (!base) base = 'captura';
  while (new TextEncoder().encode(`${base}.${extension}`).length > 180) base = base.slice(0, -1);
  return `${base}.${extension}`;
}

interface ClipboardLike {
  items?: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }>;
  files?: ArrayLike<File>;
}

/**
 * Imagen pegada con Ctrl+V: Impr Pant, Win+Shift+S o «Copiar imagen» del navegador entregan un
 * archivo sin nombre útil (normalmente «image.png»). Se ignora el texto o HTML que acompaña.
 */
export function captureFileFromClipboard(data: ClipboardLike | null | undefined, now = new Date()): File | null {
  if (!data) return null;
  const fromItems = Array.from(data.items ?? []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile());
  const file = fromItems.find((f): f is File => Boolean(f)) ?? Array.from(data.files ?? []).find(f => f.type.startsWith('image/')) ?? null;
  if (!file) return null;
  if (file.name && !/^image\.\w+$/i.test(file.name)) return file;
  const stamp = now.toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-');
  const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  return new File([file], `captura pegada ${stamp}.${extension}`, { type: file.type, lastModified: now.getTime() });
}

/**
 * Recodifica la imagen en un canvas, la reduce a CAPTURE_MAX_SIDE por lado y la entrega como WebP
 * (más liviana para subir y guardar; varios monitores suben a la vez).
 * Si el navegador no sabe codificar WebP (Safari antiguo), entrega PNG y el servidor lo convierte.
 * El servidor vuelve a decodificar y guarda siempre WebP, así que esto no reemplaza su validación.
 */
export async function toCaptureImage(file: File): Promise<File> {
  if (file.size > CAPTURE_MAX_INPUT_BYTES) throw new Error('La imagen supera 25 MiB.');
  const format = detectImageFormat(new Uint8Array(await file.slice(0, 256).arrayBuffer()));
  if (!CONVERTIBLE.has(format)) throw new Error(unsupported(format));
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('No se pudo leer la imagen: el archivo está dañado o incompleto.'); }
  try {
    if (bitmap.width > CAPTURE_MAX_INPUT_SIDE || bitmap.height > CAPTURE_MAX_INPUT_SIDE) throw new Error(`La imagen debe tener como máximo ${CAPTURE_MAX_INPUT_SIDE} px por eje.`);
    const size = captureSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no pudo preparar la imagen.');
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const encode = (quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    let blob = await encode(CAPTURE_WEBP_QUALITY);
    if (blob?.type === 'image/webp' && blob.size > CAPTURE_TARGET_BYTES) blob = (await encode(CAPTURE_WEBP_FALLBACK_QUALITY)) ?? blob;
    if (!blob) throw new Error('El navegador no pudo convertir la imagen.');
    if (blob.size > CAPTURE_MAX_BYTES) throw new Error('La imagen convertida supera 10 MiB. Recorta la captura o reduce su tamaño.');
    const webp = blob.type === 'image/webp';
    return new File([blob], safeCaptureName(file.name, webp ? 'webp' : 'png'), { type: webp ? 'image/webp' : 'image/png', lastModified: file.lastModified });
  } finally { bitmap.close(); }
}
