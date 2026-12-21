// Panel de aprobación en un Chrome real con la API simulada (no levanta el proyecto).
// Ejecutar: npm run test:reemplazos:browser
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  '@/api/client': `export const apiErrorMessage = e => e.message;
    export const api = { post: async (url, body, config) => { window.posts.push({ url, body, headers: config.headers }); if (window.failPost) { const e = new Error(window.failPost); e.response = {}; throw e; } const id = Number(url.split('/')[3]); window.rows = body.status === 'REJECTED' ? window.rows.filter(r => r.coverageId !== id) : window.rows.map(r => r.coverageId === id ? { ...r, status: 'AUTHORIZED' } : r); } };`,
  './useOperations': `const context = { role: 'administrador' }, headers = { 'X-Class-Session-Context': 'proceso' };
    export const useOperations = () => ({ context: { role: window.role }, scope: ['operations'], headers, read: async (path, q) => { window.reads.push(path); return { data: window.rows.slice((q.page - 1) * q.limit, q.page * q.limit), total: window.rows.length, pending: window.rows.filter(r => r.status === 'PENDING').length }; } });`,
};
let browser, page;
const row = (coverageId, patch = {}) => ({ coverageId, recordId: coverageId, version: 7, status: 'PENDING', mode: 'PLANNED', date: '2026-12-21T00:00:00.000Z', period: 3, start: '2026-12-21T22:30:00Z', end: '2026-12-21T23:10:00Z', started: false, classroom: 'B-101', course: 'Química', titular: 'Ana Titular', replacement: 'Luis Reemplazo', requestedBy: 'monitor@test.invalid', requestedAt: '2026-12-21T22:35:00Z', reason: 'Propuesta desde el estado del bloque', documentStatus: null, ...patch });

before(async () => {
  const bundle = await build({
    stdin: { resolveDir: root, loader: 'tsx', contents: `import { createRoot } from 'react-dom/client'; import { QueryClient, QueryClientProvider } from '@tanstack/react-query'; import { CoverageReviewPanel } from './src/features/operations/CoverageReviewPanel';
      window.mount = () => { window.root?.unmount(); window.root = createRoot(document.getElementById('app')); window.root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CoverageReviewPanel /></QueryClientProvider>); };` },
    bundle: true, format: 'iife', write: false, logLevel: 'silent', jsx: 'automatic', alias: { '@': `${root}src` }, define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^(@\/api\/client|\.\/useOperations)$/ }, args => ({ path: args.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    } }],
  });
  browser = await chromium.launch({ channel: process.env.CAPTURE_TEST_CHANNEL ?? 'chrome' });
  page = await browser.newPage();
  await page.setContent('<!doctype html><body><div id="app"></div></body>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});
after(() => browser?.close());
const mount = (rows, role = 'administrador', failPost = '') => page.evaluate(([rows, role, failPost]) => { Object.assign(window, { rows, role, failPost, posts: [], reads: [] }); window.mount(); }, [rows, role, failPost]);
const button = name => page.getByRole('button', { name });

test('aprobar envía la decisión sin motivo y la fila queda como aprobada con documento pendiente', async () => {
  await mount([row(1), row(2, { status: 'AUTHORIZED', mode: 'EMERGENCY' })]);
  await page.getByText('1 por aprobar. 1 aprobado sin documento del titular.').waitFor();
  await button('Revisar reemplazo').click();
  assert.equal(await button('Rechazar reemplazo').isDisabled(), true);
  await button('Aprobar reemplazo').click();
  await page.getByText('Ninguno por aprobar. 2 aprobados sin documento del titular.').waitFor();
  assert.deepEqual(await page.evaluate(() => window.posts), [{ url: '/class-session-records/replacements/1/resolve', headers: { 'X-Class-Session-Context': 'proceso' }, body: { expectedVersion: 7, status: 'AUTHORIZED', reason: 'Reemplazo aprobado; documento pendiente del docente' } }]);
  assert.match(await page.locator('[data-coverage="1"]').innerText(), /17:30–18:10[\s\S]*Falta que el titular lo adjunte[\s\S]*Aprobado/);
  assert.equal(await page.getByRole('dialog').count(), 0);
});
test('rechazar exige motivo y advierte si el bloque ya tiene horas', async () => {
  await mount([row(1, { started: true })]);
  await button('Revisar reemplazo').click();
  await page.getByText('El bloque ya tiene horas registradas').waitFor();
  await page.getByRole('textbox').fill('No corresponde al curso');
  await button('Rechazar reemplazo').click();
  await page.locator('section').waitFor({ state: 'detached' });
  assert.equal((await page.evaluate(() => window.posts))[0].body.reason, 'No corresponde al curso');
});
test('un conflicto se muestra en el diálogo y no se da por aprobado', async () => {
  await mount([row(1)], 'administrador', 'Versión desactualizada');
  await button('Revisar reemplazo').click();
  await button('Aprobar reemplazo').click();
  await page.getByRole('alert').getByText('Versión desactualizada').waitFor();
  assert.equal(await page.locator('[data-coverage="1"]').getAttribute('data-state'), 'PENDING');
});
test('otros roles no consultan ni ven la lista', async () => {
  await mount([row(1)], 'supervisor');
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => window.reads), []);
  assert.equal(await page.locator('#app').innerText(), '');
});
