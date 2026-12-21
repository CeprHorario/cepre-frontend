// Selector de docente reemplazante en un Chrome real con la API simulada (no levanta el proyecto).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  '@/api/client': `export const apiErrorMessage = e => e.message; export const api = {};`,
  '@/auth/AuthProvider': `const user = { id: 'cuenta' }; export const useAuth = () => ({ user });`,
  './service': `export const createPartsApi = process => ({ people: async (id, kind, search, page) => { window.reads.push({ process, id, kind, search, page }); if (window.fail) throw new Error(window.fail); const all = window.people.filter(p => (p.name + p.email).toLowerCase().includes(search.toLowerCase())); return { data: all.slice((page - 1) * 25, page * 25), total: all.length }; } });`,
};
let browser, page;
before(async () => {
  const bundle = await build({
    stdin: { resolveDir: root, loader: 'tsx', contents: `import { useState } from 'react'; import { createRoot } from 'react-dom/client'; import { QueryClient, QueryClientProvider } from '@tanstack/react-query'; import { ReplacementPicker } from './src/features/partes/ReplacementPicker';
      const record = { id: 9, version: 1, snapshot: { course: 'Química' } };
      const App = () => { const [value, set] = useState(''); window.value = value; return <ReplacementPicker record={record as never} process="proceso" value={value} disabled={false} onChange={set} />; };
      window.mount = () => { window.root?.unmount(); window.root = createRoot(document.getElementById('app')); window.root.render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>); };` },
    bundle: true, format: 'iife', write: false, logLevel: 'silent', jsx: 'automatic', alias: { '@': `${root}src` }, define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^(@\/api\/client|@\/auth\/AuthProvider|\.\/service)$/ }, args => ({ path: args.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    } }],
  });
  browser = await chromium.launch({ channel: process.env.CAPTURE_TEST_CHANNEL ?? 'chrome' });
  page = await browser.newPage();
  await page.setContent('<!doctype html><body><div id="app"></div></body>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});
after(() => browser?.close());
const mount = (people, fail = '') => page.evaluate(([people, fail]) => { Object.assign(window, { people, fail, reads: [] }); window.mount(); }, [people, fail]);
const ana = { id: '1', name: 'Ana Libre', email: 'ana@test.invalid', availabilityRegistered: true }, luis = { id: '2', name: 'Luis Nuevo', email: 'luis@test.invalid', availabilityRegistered: false };
const select = () => page.getByLabel('Docente reemplazante');

test('carga sola la lista del bloque y elegir entrega el correo', async () => {
  await mount([ana, luis]);
  await page.getByText('2 docentes libres en este bloque.').waitFor();
  assert.deepEqual(await page.evaluate(() => window.reads), [{ process: 'proceso', id: 9, kind: 'TEACHER', search: '', page: 1 }]);
  assert.equal(await page.locator('input[type=email]').count(), 0);
  await select().selectOption('ana@test.invalid');
  assert.equal(await page.evaluate(() => window.value), 'ana@test.invalid');
  assert.equal(await page.getByText('todavía no registró su disponibilidad').count(), 0);
});
test('avisa si el elegido no registró disponibilidad y conserva la elección al buscar otro', async () => {
  await mount([ana, luis]);
  await page.getByText('2 docentes libres').waitFor();
  await select().selectOption('luis@test.invalid');
  await page.getByText('todavía no registró su disponibilidad').waitFor();
  await page.getByRole('searchbox').fill('ana');
  await page.getByText('1 docente libre en este bloque.').waitFor();
  assert.equal(await select().inputValue(), 'luis@test.invalid');
});
test('sin candidatos o con error lo dice y no deja elegir', async () => {
  await mount([]);
  await page.getByText('No hay docentes de este curso libres en este bloque.').waitFor();
  assert.equal(await select().locator('option').count(), 1);
  await mount([ana], 'Sin conexión');
  await page.getByRole('alert').getByText('Sin conexión').waitFor();
});
