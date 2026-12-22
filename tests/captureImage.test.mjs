import test from 'node:test';
import assert from 'node:assert/strict';
import { captureFileFromClipboard, captureSize, detectImageFormat, safeCaptureName } from '../src/features/partes/captureImage.ts';

const bytes = (...parts) => new Uint8Array(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));

// Cabeceras simuladas de cada formato (solo los bytes que lo identifican).
const SAMPLES = {
  png: bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13], 'IHDR'),
  jpeg_jfif: bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF'),
  jpeg_exif: bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x16], 'Exif'),
  webp: bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 '),
  gif87: bytes('GIF87a', [1, 0, 1, 0]),
  gif89: bytes('GIF89a', [1, 0, 1, 0]),
  bmp: bytes('BM', [0x46, 0, 0, 0]),
  heic: bytes([0, 0, 0, 0x18], 'ftypheic', [0, 0, 0, 0]),
  heif_mif1: bytes([0, 0, 0, 0x18], 'ftypmif1', [0, 0, 0, 0]),
  avif: bytes([0, 0, 0, 0x1c], 'ftypavif', [0, 0, 0, 0]),
  pdf: bytes('%PDF-1.7\n'),
  svg: bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  svg_xml: bytes('<?xml version="1.0"?>\n<svg/>'),
  svg_bom: bytes([0xef, 0xbb, 0xbf], '<svg/>'),
  texto: bytes('hola, esto no es una imagen'),
  vacio: bytes(),
  png_truncado: bytes([0x89], 'PN'),
};

test('detecta el formato real de cada tipo de archivo por sus primeros bytes', () => {
  const expected = {
    png: 'png', jpeg_jfif: 'jpeg', jpeg_exif: 'jpeg', webp: 'webp', gif87: 'gif', gif89: 'gif', bmp: 'bmp',
    heic: 'heic', heif_mif1: 'heic', avif: 'avif', pdf: 'pdf', svg: 'svg', svg_xml: 'svg', svg_bom: 'svg',
    texto: 'unknown', vacio: 'unknown', png_truncado: 'unknown',
  };
  for (const [name, sample] of Object.entries(SAMPLES)) assert.equal(detectImageFormat(sample), expected[name], name);
});

test('limpia nombres de captura y les pone la extensión del formato subido (WebP por defecto)', () => {
  assert.equal(safeCaptureName('Captura de pantalla (456).png'), 'Captura de pantalla _456.webp');
  assert.equal(safeCaptureName('Screenshot 2026-12-20 at 16.05.11.png'), 'Screenshot 2026-12-20 at 16.05.11.webp');
  assert.equal(safeCaptureName('WhatsApp Image 2026-12-20 at 4.02.01 PM.jpeg'), 'WhatsApp Image 2026-12-20 at 4.02.01 PM.webp');
  assert.equal(safeCaptureName('foto.JPG'), 'foto.webp');
  assert.equal(safeCaptureName('imagen.webp'), 'imagen.webp');
  assert.equal(safeCaptureName('IMG_0001.HEIC'), 'IMG_0001.webp');
  assert.equal(safeCaptureName('../a/b.png'), 'a_b.webp');
  assert.equal(safeCaptureName('().png'), 'captura.webp');
  assert.equal(safeCaptureName(''), 'captura.webp');
  assert.equal(safeCaptureName('Clase de matemáticas ñ.png'), 'Clase de matemáticas ñ.webp');
  // Respaldo cuando el navegador no codifica WebP.
  assert.equal(safeCaptureName('Captura de pantalla (456).png', 'png'), 'Captura de pantalla _456.png');
});

test('el nombre nunca supera 180 bytes y conserva la extensión', () => {
  for (const ext of ['webp', 'png']) {
    const name = safeCaptureName(`${'á'.repeat(200)}.png`, ext);
    assert.ok(new TextEncoder().encode(name).length <= 180);
    assert.ok(name.endsWith(`.${ext}`));
  }
});

// Portapapeles simulado con la forma de DataTransfer (items + files).
const item = (file, kind = 'file') => ({ kind, type: file?.type ?? 'text/plain', getAsFile: () => file });
const textItem = type => ({ kind: 'string', type, getAsFile: () => null });
const now = new Date('2026-12-20T16:05:11Z');

test('pegar una captura de Impr Pant o Win+Shift+S (image.png sin nombre) le asigna un nombre con fecha', () => {
  const pasted = new File([SAMPLES.png], 'image.png', { type: 'image/png' });
  const file = captureFileFromClipboard({ items: [item(pasted)], files: [pasted] }, now);
  assert.equal(file.name, 'captura pegada 2026-12-20 16-05-11.png');
  assert.equal(file.type, 'image/png');
  assert.equal(file.size, pasted.size);
});

test('una imagen JPG pegada sin nombre recibe extensión .jpg', () => {
  const pasted = new File([SAMPLES.jpeg_jfif], 'image.jpeg', { type: 'image/jpeg' });
  assert.equal(captureFileFromClipboard({ items: [item(pasted)] }, now).name, 'captura pegada 2026-12-20 16-05-11.jpg');
});

test('«Copiar imagen» del navegador trae HTML y la imagen: se toma solo la imagen', () => {
  const pasted = new File([SAMPLES.png], 'image.png', { type: 'image/png' });
  const file = captureFileFromClipboard({ items: [textItem('text/html'), textItem('text/plain'), item(pasted)] }, now);
  assert.equal(file.type, 'image/png');
  assert.match(file.name, /^captura pegada /);
});

test('copiar un archivo desde el Explorador conserva su nombre (el GIF se rechaza después, al convertir)', () => {
  for (const [name, type, sample] of [['clase.jpg', 'image/jpeg', SAMPLES.jpeg_jfif], ['clase.webp', 'image/webp', SAMPLES.webp], ['clase.gif', 'image/gif', SAMPLES.gif89]]) {
    const copied = new File([sample], name, { type });
    assert.equal(captureFileFromClipboard({ items: [item(copied)], files: [copied] }, now).name, name);
  }
});

test('navegadores que solo exponen files (sin items) también funcionan', () => {
  const copied = new File([SAMPLES.png], 'image.png', { type: 'image/png' });
  assert.match(captureFileFromClipboard({ files: [copied] }, now).name, /^captura pegada /);
});

test('pegar texto, un PDF o nada no prepara ninguna captura', () => {
  const pdf = new File([SAMPLES.pdf], 'acta.pdf', { type: 'application/pdf' });
  assert.equal(captureFileFromClipboard({ items: [textItem('text/plain')] }, now), null);
  assert.equal(captureFileFromClipboard({ items: [item(pdf)], files: [pdf] }, now), null);
  assert.equal(captureFileFromClipboard({ items: [], files: [] }, now), null);
  assert.equal(captureFileFromClipboard(null, now), null);
});

test('si getAsFile falla, usa la lista files', () => {
  const copied = new File([SAMPLES.png], 'pizarra.png', { type: 'image/png' });
  const broken = { kind: 'file', type: 'image/png', getAsFile: () => null };
  assert.equal(captureFileFromClipboard({ items: [broken], files: [copied] }, now).name, 'pizarra.png');
});

test('captureSize reduce al lado mayor de 1920 px, conserva la proporción y nunca agranda', () => {
  assert.deepEqual(captureSize(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(captureSize(2560, 1440), { width: 1920, height: 1080 });
  assert.deepEqual(captureSize(1080, 2400), { width: 864, height: 1920 });
  assert.deepEqual(captureSize(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(captureSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(captureSize(8000, 2), { width: 1920, height: 1 });
});
