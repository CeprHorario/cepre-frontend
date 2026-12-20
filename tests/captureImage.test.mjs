import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCaptureName } from '../src/features/partes/captureImage.ts';

test('limpia nombres de captura que el backend rechazaba', () => {
  assert.equal(safeCaptureName('Captura de pantalla (456).png'), 'Captura de pantalla _456.png');
  assert.equal(safeCaptureName('foto.JPG'), 'foto.png');
  assert.equal(safeCaptureName('imagen.webp'), 'imagen.png');
  assert.equal(safeCaptureName('../a/b.png'), 'a_b.png');
  assert.equal(safeCaptureName('().png'), 'captura.png');
  assert.equal(safeCaptureName('Clase de matemáticas ñ.png'), 'Clase de matemáticas ñ.png');
});

test('el nombre nunca supera 180 bytes y conserva la extensión', () => {
  const name = safeCaptureName(`${'á'.repeat(200)}.png`);
  assert.ok(new TextEncoder().encode(name).length <= 180);
  assert.ok(name.endsWith('.png'));
});
