// Solicitud de reemplazo por pasos en un Chrome real con la API simulada (no levanta el proyecto).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
// Opcionales: CSS compilado (carpeta assets de un build) y carpeta para capturas.
const { FORM_TEST_CSS: cssDir, FORM_TEST_SHOTS: shots } = process.env;
const stubs = {
  '@/api/client': `export const apiErrorMessage = e => e.message; export const api = { post: async (url, body) => { window.sent.push({ url, ...JSON.parse(body.get('data')) }); return { data: { status: 'PENDING', subject_role: 'monitor' } }; } };`,
  './useOperations': `const context = { accountId: 'a', role: 'monitor', name: 'Prueba', shifts: [{ id: 1, name: 'Turno 01' }, { id: 2, name: 'Turno 02' }], profile: { name: 'I-201 Ingenierías', dni: '00000000', email: '201i@test.invalid', classId: 'c1', classroom: 'I-201', shiftId: 2, shift: 'Turno 02', area: 'Ingenierías', supervisor: 'Supervisor de prueba' } };
    const day = h => new Date(Date.now() + 86400000 + h * 2400000).toISOString();
    const people = [{ id: 'p1', name: 'S-101 Sociales', email: '101s@test.invalid', classroom: 'S-101', shift: 'Turno 01' }, { id: 'p2', name: 'I-101 Ingenierías', email: '101i@test.invalid', classroom: 'I-101', shift: 'Turno 01' }];
    export const useOperations = () => ({ context, scope: ['t'], headers: {}, read: async (path, q) => { if (path === 'options') return { blocks: [1, 2].map(n => ({ hourSessionId: n, period: n, shiftId: 2, className: 'I-201', course: 'Física', start: day(n), end: day(n + 1) })) }; const data = people.filter(p => q.candidateId ? p.id === q.candidateId : (p.name + p.email).toLowerCase().includes((q.search ?? '').toLowerCase())); return { data, total: data.length }; } });`,
  './RequestPdfViewer': `export const requestPdf = async () => new Blob(['pdf']); export const RequestPdfViewer = () => null;`,
};
let browser, page;
before(async () => {
  const bundle = await build({
    stdin: { resolveDir: root, loader: 'tsx', contents: `import { createRoot } from 'react-dom/client'; import { QueryClient, QueryClientProvider } from '@tanstack/react-query'; import { ReplacementRequestForm } from './src/features/operations/ReplacementRequestForm';
      window.mount = () => { window.sent = []; window.saved = 0; window.root?.unmount(); window.root = createRoot(document.getElementById('app')); window.root.render(<QueryClientProvider client={new QueryClient()}><ReplacementRequestForm existing={null} onClose={() => {}} onSaved={() => { window.saved++; }} /></QueryClientProvider>); };` },
    bundle: true, format: 'iife', write: false, logLevel: 'silent', jsx: 'automatic', alias: { '@': `${root}src` }, define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^(@\/api\/client|\.\/useOperations|\.\/RequestPdfViewer)$/ }, args => ({ path: args.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    } }],
  });
  browser = await chromium.launch(process.env.CAPTURE_TEST_EXECUTABLE ? { executablePath: process.env.CAPTURE_TEST_EXECUTABLE } : { channel: process.env.CAPTURE_TEST_CHANNEL ?? 'chrome' });
  page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  // crypto.randomUUID exige un origen seguro.
  await page.route('https://form.test.invalid/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><div id="app"></div></body>' }));
  await page.goto('https://form.test.invalid/');
  if (cssDir) for (const file of readdirSync(cssDir).filter(f => f.endsWith('.css'))) await page.addStyleTag({ content: readFileSync(`${cssDir}/${file}`, 'utf8') });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});
after(() => browser?.close());
const button = name => page.getByRole('button', { name, exact: true });
const heading = name => page.getByRole('heading', { name, exact: true, level: 3 }).waitFor();
const shot = async name => { if (!shots) return; for (const [size, width, height] of [['pc', 1280, 860], ['movil', 390, 844]]) { await page.setViewportSize({ width, height }); await page.screenshot({ path: `${shots}/${name}-${size}.png` }); } await page.setViewportSize({ width: 1280, height: 860 }); };

test('avanza en tres pasos, avisa solo al continuar y vuelve sin perder datos', async () => {
  await page.evaluate(() => window.mount());
  await heading('Fecha y bloques');
  await page.getByText('Todo el turno ·').waitFor();
  await shot('1-fecha');
  await button('Continuar').click();

  await heading('Reemplazante');
  const person = page.getByRole('combobox', { name: 'Reemplazante propuesto' });
  await person.locator('option[value=p1]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('[aria-invalid=true]').count(), 0);
  await shot('2-reemplazante');
  await button('Continuar').click();
  await page.getByText('Elige a la persona que te cubrirá.').waitFor();
  assert.equal(await person.evaluate(el => el === document.activeElement), true);
  await shot('2-reemplazante-falta');
  await page.getByLabel('Buscar reemplazante').fill('S-101');
  await person.selectOption('p1');
  await button('Continuar').click();

  await heading('Motivo y anexos');
  assert.equal(await page.locator('[aria-invalid=true]').count(), 0);
  await shot('3-motivo');
  await button('Previsualizar documento').click();
  await page.getByText('Adjunta al menos un documento de sustento.').waitFor();
  assert.equal(await page.locator('[aria-invalid=true]').count(), 3);
  await shot('3-motivo-falta');
  await page.getByLabel('Domicilio').fill('Calle de prueba 123');
  await page.getByLabel('Distrito').fill('Cercado');
  await page.getByLabel('Motivo documentado').fill('Tengo una cita médica programada');

  await button('Atrás').click();
  await heading('Reemplazante');
  assert.equal(await person.inputValue(), 'p1');
  await page.getByRole('button', { name: 'Fecha y bloques' }).click();
  await heading('Fecha y bloques');
  await button('Continuar').click();
  await button('Continuar').click();
  await heading('Motivo y anexos');
  assert.equal(await page.getByLabel('Motivo documentado').inputValue(), 'Tengo una cita médica programada');

  await page.locator('input[type=file]').setInputFiles({ name: 'cita.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') });
  await page.getByLabel('Descripción del anexo 1').fill('Constancia de cita');
  assert.equal(await button('Enviar solicitud').count(), 0);
  await button('Previsualizar documento').click();
  await button('Enviar solicitud').waitFor();
  await shot('3-listo');
  await button('Enviar solicitud').click();
  await page.waitForFunction(() => window.saved === 1);
  const [sent] = await page.evaluate(() => window.sent);
  assert.deepEqual([sent.replacementUserId, sent.hourSessionIds, sent.district, sent.annexDescriptions], ['p1', [1, 2], 'Cercado', ['Constancia de cita']]);
});

test('pide marcar un bloque y justificar la excepción de turno', async () => {
  await page.evaluate(() => window.mount());
  await page.getByText('Todo el turno ·').waitFor();
  await page.getByLabel('Cobertura solicitada').selectOption('PARTIAL');
  await button('Continuar').click();
  await page.getByText('Marca al menos un bloque para continuar.').waitFor();
  await page.getByRole('checkbox').first().check();
  await button('Continuar').click();
  await page.getByRole('combobox', { name: 'Reemplazante propuesto' }).selectOption('p2');
  await page.getByRole('checkbox').check();
  await button('Continuar').click();
  await page.getByText('Explica el motivo con al menos 10 caracteres.').waitFor();
  await page.getByLabel('¿Por qué necesitas la excepción?').fill('Nadie de otro turno puede');
  await button('Continuar').click();
  await heading('Motivo y anexos');
});
