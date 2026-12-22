import test from 'node:test';
import assert from 'node:assert/strict';
import { retrySessionCheck, sessionEnded, sessionRetryDelay, SESSION_RETRIES } from '../src/auth/sessionErrors.ts';

const http = status => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });
const network = Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });
const timeout = Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' });

test('solo un 401 termina la sesión', () => {
  assert.equal(sessionEnded(http(401)), true);
  for (const error of [http(500), http(502), http(503), http(504), http(403), http(429), network, timeout, new Error('x'), null, undefined])
    assert.equal(sessionEnded(error), false, String(error?.message));
});

test('un servidor cargado (5xx, timeout, red) se reintenta; un 401 no', () => {
  for (const error of [http(502), http(504), network, timeout]) {
    assert.equal(retrySessionCheck(0, error), true);
    assert.equal(retrySessionCheck(SESSION_RETRIES - 1, error), true);
    assert.equal(retrySessionCheck(SESSION_RETRIES, error), false);
  }
  assert.equal(retrySessionCheck(0, http(401)), false);
});

test('la espera entre reintentos crece y tiene tope', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(sessionRetryDelay), [1000, 2000, 4000, 8000, 10000, 10000]);
});
