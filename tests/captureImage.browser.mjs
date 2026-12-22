// Capturas de parte en un Chrome real: cada formato (menos GIF) se convierte a WebP antes de subir.
// Ejecutar: npm run test:capturas:browser (usa el Chrome instalado; no levanta el proyecto).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

// ---------- PNG simulados (Node) ----------
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data = Buffer.alloc(0)) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** PNG decodificable con color, profundidad, entrelazado, paleta y chunks extra configurables. */
function png({ width = 4, height = 3, color = 6, depth = 8, interlace = 0, extra = [], palette } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth; ihdr[9] = color; ihdr[12] = interlace;
  const bpp = CHANNELS[color] * (depth / 8);
  let raw;
  if (interlace) {
    if (width !== 1 || height !== 1) throw new Error('El fixture entrelazado es de 1x1 (solo pasada 1).');
    raw = Buffer.concat([Buffer.from([0]), Buffer.alloc(bpp, 0x7f)]);
  } else {
    const row = Buffer.alloc(1 + width * bpp);
    for (let i = 1; i < row.length; i++) row[i] = (i * 37) % (color === 3 ? palette.length / 3 : 256);
    raw = Buffer.concat(Array.from({ length: height }, () => row));
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), ...extra,
    ...(palette ? [chunk('PLTE', Buffer.from(palette))] : []),
    chunk('IDAT', deflateSync(raw)), chunk('IEND'),
  ]);
}
// GIF 1x1 canónico (el «pixel transparente» de la web).
const GIF_1X1 = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
function bmp(width = 2, height = 2) {
  const rowSize = Math.ceil((width * 3) / 4) * 4, size = 54 + rowSize * height, b = Buffer.alloc(size);
  b.write('BM', 0, 'latin1'); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18); b.writeInt32LE(height, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(rowSize * height, 34);
  for (let i = 54; i < size; i++) b[i] = (i * 13) % 256;
  return b;
}

// ---------- Lectura de la salida WebP ----------
/** Dimensiones de un WebP (VP8, VP8L o VP8X) o null si no es un WebP válido. */
function webpInfo(buf) {
  if (buf.length < 30 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (buf.readUInt32LE(4) + 8 !== buf.length) return null;
  const kind = buf.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return { kind, width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { kind, width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  if (kind === 'VP8X') return { kind, width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, animated: Boolean(buf[20] & 0x02) };
  return null;
}

// ---------- Navegador ----------
let browser, page;
before(async () => {
  const bundle = await build({ entryPoints: [new URL('../src/features/partes/captureImage.ts', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')], bundle: true, format: 'iife', globalName: 'Cap', write: false, logLevel: 'silent' });
  browser = await chromium.launch({ channel: process.env.CAPTURE_TEST_CHANNEL ?? 'chrome' });
  page = await browser.newPage();
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  // Helpers de página: generar JPG/WebP/ruido con canvas y convertir.
  await page.addScriptTag({ content: `
    window.fromBytes = (bytes, name, type) => new File([new Uint8Array(bytes)], name, { type });
    window.canvasBlob = async (type, w = 320, h = 180, noise = false) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      if (noise) { const d = g.createImageData(w, h); for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, Math.min(i + 65536, d.data.length))); for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255; g.putImageData(d, 0, 0); }
      else { g.fillStyle = '#1C2140'; g.fillRect(0, 0, w, h); g.fillStyle = '#B58B3E'; g.fillRect(20, 20, w / 2, h / 2); }
      return new Promise(r => c.toBlob(r, type, 0.92));
    };
    window.run = async file => {
      try {
        const out = await Cap.toCaptureImage(file);
        const bitmap = await createImageBitmap(out); const dims = [bitmap.width, bitmap.height]; bitmap.close();
        return { ok: true, name: out.name, type: out.type, dims, bytes: [...new Uint8Array(await out.arrayBuffer())] };
      } catch (e) { return { ok: false, error: e.message }; }
    };` });
});
after(async () => { await browser?.close(); });

const convert = (bytes, name, type) => page.evaluate(([b, n, t]) => window.run(window.fromBytes(b, n, t)), [[...bytes], name, type]);
const fromCanvas = (format, name, type, w, h, noise) => page.evaluate(async ([f, n, t, w, h, noise]) => {
  const blob = await window.canvasBlob(f, w, h, noise);
  return window.run(new File([blob], n, { type: t ?? blob.type }));
}, [format, name, type, w, h, noise]);
function assertWebp(result, { name, dims }) {
  assert.equal(result.ok, true, result.error);
  assert.equal(result.type, 'image/webp');
  assert.equal(result.name, name);
  const info = webpInfo(Buffer.from(result.bytes));
  assert.ok(info, 'la salida no es un WebP válido');
  assert.equal(info.animated ?? false, false);
  if (dims) { assert.deepEqual(result.dims, dims); assert.deepEqual([info.width, info.height], dims); }
}

const PNG_CASES = [
  ['PNG RGBA 8 bits', png({ color: 6 }), [4, 3]],
  ['PNG RGB 24 bits', png({ color: 2 }), [4, 3]],
  ['PNG escala de grises', png({ color: 0 }), [4, 3]],
  ['PNG gris con alfa', png({ color: 4 }), [4, 3]],
  ['PNG con paleta (indexado)', png({ color: 3, palette: [255, 0, 0, 0, 255, 0, 0, 0, 255] }), [4, 3]],
  ['PNG de 16 bits', png({ color: 6, depth: 16 }), [4, 3]],
  ['PNG entrelazado (Adam7)', png({ width: 1, height: 1, interlace: 1 }), [1, 1]],
  ['PNG con texto y gamma (Recortes de Windows)', png({ extra: [chunk('gAMA', Buffer.from([0, 0, 0xb1, 0x8f])), chunk('tEXt', Buffer.from('Software\0Snipping Tool'))] }), [4, 3]],
];
for (const [label, bytes, dims] of PNG_CASES)
  test(`${label}: se convierte a WebP`, async () => {
    assertWebp(await convert(bytes, 'Captura de pantalla (456).png', 'image/png'), { name: 'Captura de pantalla _456.webp', dims });
  });

test('JPG generado por el navegador', async () => assertWebp(await fromCanvas('image/jpeg', 'foto clase.jpg', 'image/jpeg'), { name: 'foto clase.webp', dims: [320, 180] }));
test('WebP generado por el navegador', async () => assertWebp(await fromCanvas('image/webp', 'pizarra.webp', 'image/webp'), { name: 'pizarra.webp', dims: [320, 180] }));
test('JPG guardado con extensión .png (el caso de "no tiene firma PNG")', async () => assertWebp(await fromCanvas('image/jpeg', 'Captura de pantalla (457).png', 'image/png'), { name: 'Captura de pantalla _457.webp', dims: [320, 180] }));
test('WebP guardado con extensión .png y sin MIME', async () => assertWebp(await fromCanvas('image/webp', 'captura.png', ''), { name: 'captura.webp', dims: [320, 180] }));
test('PNG guardado con extensión .jpg', async () => assertWebp(await convert(png(), 'imagen.jpg', 'image/jpeg'), { name: 'imagen.webp', dims: [4, 3] }));
test('GIF: no se acepta', async () => {
  const result = await convert(GIF_1X1, 'animación.gif', 'image/gif');
  assert.equal(result.ok, false);
  assert.match(result.error, /No se aceptan GIF/);
});
test('GIF disfrazado de .png: tampoco se acepta', async () => {
  const result = await convert(GIF_1X1, 'captura.png', 'image/png');
  assert.equal(result.ok, false);
  assert.match(result.error, /No se aceptan GIF/);
});
test('navegador sin codificador WebP (Safari antiguo): se sube PNG y el servidor lo convierte', async () => {
  const result = await page.evaluate(async bytes => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb) { return original.call(this, cb, 'image/png'); };
    try { return await window.run(window.fromBytes(bytes, 'Captura de pantalla (458).png', 'image/png')); }
    finally { HTMLCanvasElement.prototype.toBlob = original; }
  }, [...png()]);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.type, 'image/png');
  assert.equal(result.name, 'Captura de pantalla _458.png');
  assert.equal(Buffer.from(result.bytes).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});
test('BMP de 24 bits', async () => assertWebp(await convert(bmp(2, 2), 'escaneo.bmp', 'image/bmp'), { name: 'escaneo.webp', dims: [2, 2] }));
test('nombre de WhatsApp con espacios y puntos', async () => assertWebp(await fromCanvas('image/jpeg', 'WhatsApp Image 2026-12-20 at 4.02.01 PM.jpeg', 'image/jpeg'), { name: 'WhatsApp Image 2026-12-20 at 4.02.01 PM.webp' }));

test('Ctrl+V de una captura (Impr Pant): evento paste real con DataTransfer', async () => {
  const result = await page.evaluate(async bytes => {
    const pasted = new Promise(resolve => document.addEventListener('paste', e => resolve(Cap.captureFileFromClipboard(e.clipboardData, new Date('2026-12-20T16:05:11Z'))), { once: true }));
    const dt = new DataTransfer();
    dt.setData('text/html', '<img src="blob:x">');
    dt.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    return window.run(await pasted);
  }, [...png({ color: 2, width: 8, height: 8 })]);
  assertWebp(result, { name: 'captura pegada 2026-12-20 16-05-11.webp', dims: [8, 8] });
});

test('Ctrl+V de texto no prepara captura', async () => {
  const file = await page.evaluate(async () => {
    const pasted = new Promise(resolve => document.addEventListener('paste', e => resolve(Cap.captureFileFromClipboard(e.clipboardData)), { once: true }));
    const dt = new DataTransfer(); dt.setData('text/plain', 'hola');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    return (await pasted) === null;
  });
  assert.equal(file, true);
});

const REJECTED = [
  ['HEIC de iPhone', Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(16)]), 'IMG_0001.png', 'image/png', /HEIC/],
  ['SVG renombrado', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), 'logo.png', 'image/png', /SVG/],
  ['PDF renombrado', Buffer.from('%PDF-1.7\n%âãÏÓ\n'), 'acta.png', 'image/png', /PDF/],
  ['texto renombrado', Buffer.from('esto no es una imagen'), 'nota.png', 'image/png', /no es una imagen/],
  ['archivo vacío', Buffer.alloc(0), 'vacia.png', 'image/png', /no es una imagen/],
  ['PNG truncado (descarga incompleta)', png().subarray(0, 40), 'cortada.png', 'image/png', /dañado o incompleto/],
  ['PNG de 8193 px de ancho', png({ width: 8193, height: 1, color: 0 }), 'ancha.png', 'image/png', /8192 px/],
];
for (const [label, bytes, name, type, message] of REJECTED)
  test(`${label}: se rechaza con un mensaje claro`, async () => {
    const result = await convert(bytes, name, type);
    assert.equal(result.ok, false);
    assert.match(result.error, message);
  });

test('archivo de más de 25 MiB se rechaza antes de decodificar', async () => {
  const result = await page.evaluate(async () => {
    const big = new Uint8Array(26 * 1024 * 1024); big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return window.run(new File([big], 'enorme.png', { type: 'image/png' }));
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /25 MiB/);
});

test('si la imagen convertida supera 10 MiB se rechaza (codificador simulado)', async () => {
  const result = await page.evaluate(async bytes => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob([new Uint8Array(11 * 1024 * 1024)], { type: 'image/webp' }));
    try { return await window.run(window.fromBytes(bytes, 'enorme.png', 'image/png')); }
    finally { HTMLCanvasElement.prototype.toBlob = original; }
  }, [...png()]);
  assert.equal(result.ok, false);
  assert.match(result.error, /10 MiB/);
});

test('una captura grande se reduce a 1920 px por lado y conserva la proporción', async () => {
  assertWebp(await fromCanvas('image/png', 'pantalla 4k.png', 'image/png', 3840, 2160), { name: 'pantalla 4k.webp', dims: [1920, 1080] });
  assertWebp(await fromCanvas('image/jpeg', 'vertical.jpg', 'image/jpeg', 1500, 3000), { name: 'vertical.webp', dims: [960, 1920] });
});

test('una foto de más de 4096 px ya no se rechaza: se reduce', async () => {
  assertWebp(await convert(png({ width: 5000, height: 1, color: 0 }), 'panoramica.png', 'image/png'), { name: 'panoramica.webp', dims: [1920, 1] });
});

test('una captura Full HD con ruido (peor caso) queda muy por debajo del límite', async () => {
  const result = await fromCanvas('image/png', 'ruido.png', 'image/png', 2560, 1440, true);
  assertWebp(result, { name: 'ruido.webp', dims: [1920, 1080] });
  assert.ok(result.bytes.length < 3 * 1024 * 1024, `pesa ${result.bytes.length} bytes`);
});

test('si la primera codificación supera el objetivo se recodifica con menor calidad', async () => {
  const qualities = await page.evaluate(async bytes => {
    const original = HTMLCanvasElement.prototype.toBlob, seen = [];
    HTMLCanvasElement.prototype.toBlob = (cb, type, quality) => { seen.push(quality); cb(new Blob([new Uint8Array(quality > 0.75 ? 900 * 1024 : 100)], { type: 'image/webp' })); };
    try { const out = await Cap.toCaptureImage(window.fromBytes(bytes, 'pesada.png', 'image/png')); return { seen, type: out.type, size: out.size }; }
    finally { HTMLCanvasElement.prototype.toBlob = original; }
  }, [...png()]);
  assert.deepEqual(qualities, { seen: [0.82, 0.7], type: 'image/webp', size: 100 });
});
