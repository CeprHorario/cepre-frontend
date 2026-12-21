import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkedCandidate, coverageScopeLabel, decisionMessage, decisionReasonMissing, isCoverageLocked, isFinished, offeredShift, reasonHint,
  requestDateError, selectedHours, submittedMessage,
} from '../src/features/operations/requestForm.ts';

// 21-dic-2026, hora de Lima (UTC-5): bloques 07:00–07:40, 07:45–08:25 y 08:30–09:10.
const block = (hourSessionId, start, end) => ({ hourSessionId, start: `2026-12-21T${start}:00Z`, end: `2026-12-21T${end}:00Z` });
const blocks = [block(11, '12:00', '12:40'), block(12, '12:45', '13:25'), block(13, '13:30', '14:10')];
const at = time => Date.parse(`2026-12-21T${time}:00Z`);

test('un bloque termina exactamente en su hora de fin (misma regla que el backend)', () => {
  assert.equal(isFinished(blocks[0], at('12:39')), false);
  assert.equal(isFinished(blocks[0], at('12:40')), true);
});

test('«Todo el turno» a media jornada solo incluye los bloques pendientes', () => {
  assert.deepEqual(selectedHours({ blocks, full: true, partial: [], now: at('12:50') }), [12, 13]);
  assert.deepEqual(selectedHours({ blocks, full: true, partial: [], now: at('11:00') }), [11, 12, 13]);
  assert.deepEqual(selectedHours({ blocks, full: true, partial: [], now: at('15:00') }), []);
});

test('la selección parcial se interseca con las nuevas opciones y se recupera al volver de fecha', () => {
  const partial = [12, 13];
  const otherDay = [block(12, '12:45', '13:25'), block(14, '15:00', '15:40')].map(b => ({ ...b, start: b.start.replace('21T', '22T'), end: b.end.replace('21T', '22T') }));
  assert.deepEqual(selectedHours({ blocks: otherDay, full: false, partial, now: at('11:00') }), [12]);
  // La selección cruda no se toca: al volver a la fecha original siguen los dos bloques.
  assert.deepEqual(selectedHours({ blocks, full: false, partial, now: at('11:00') }), [12, 13]);
  // Un bloque elegido que ya terminó no se envía.
  assert.deepEqual(selectedHours({ blocks, full: false, partial, now: at('13:30') }), [13]);
});

test('un turno preferido solo se usa mientras sigue entre las opciones', () => {
  assert.equal(offeredShift([1, 2], 2), 2);
  assert.equal(offeredShift([1], 2), 1);
  assert.equal(offeredShift([], 2), undefined);
});

test('el documento de una cobertura envía exactamente los bloques del parte, aunque ya hayan terminado', () => {
  assert.deepEqual(selectedHours({ blocks, full: true, partial: [], locked: [12], now: at('20:00') }), [12]);
});

test('la etiqueta de alcance usa la regla del backend y no califica sin ella', () => {
  assert.equal(coverageScopeLabel(true), 'Bloques del parte · Todo el turno');
  assert.equal(coverageScopeLabel(false), 'Bloques del parte · Cobertura parcial');
  assert.equal(coverageScopeLabel(undefined), 'Bloques del parte');
});

test('la corrección de un documento de cobertura sigue bloqueada y acepta la fecha pasada', () => {
  assert.equal(isCoverageLocked(null, { coverage_operation_id: 'op-1' }), true);
  assert.equal(isCoverageLocked({ operationId: 'op-1' }, null), true);
  assert.equal(isCoverageLocked(null, { coverage_operation_id: null }), false);
  assert.equal(requestDateError('2026-12-19', '2026-12-21', true), undefined);
  assert.equal(requestDateError('2026-12-19', '2026-12-21', false), 'Selecciona una fecha actual o futura');
  assert.equal(requestDateError('', '2026-12-21', true), 'Selecciona la fecha del reemplazo');
});

test('solo la consulta exacta confirmada permite conservar el reemplazante y previsualizar', () => {
  const person = { id: 'a', name: 'Ana' };
  const match = { isSuccess: true, fetchStatus: 'idle', data: { data: [person], total: 1 } };
  assert.equal(checkedCandidate('a', match), person);
  assert.equal(checkedCandidate('a', { ...match, fetchStatus: 'fetching' }), undefined);
  assert.equal(checkedCandidate('a', { ...match, fetchStatus: 'paused' }), undefined);
  assert.equal(checkedCandidate('a', { ...match, isSuccess: false }), undefined);
  assert.equal(checkedCandidate('', match), undefined);
  assert.equal(checkedCandidate('b', match), null);
  assert.equal(checkedCandidate('a', { ...match, data: { data: [], total: 0 } }), null);
});

test('las confirmaciones nombran al destinatario real y la decisión', () => {
  assert.equal(submittedMessage({ status: 'PENDING', subject_role: 'profesor' }, false), 'Solicitud enviada a coordinación');
  assert.equal(submittedMessage({ status: 'PENDING', subject_role: 'monitor' }, false), 'Solicitud enviada a supervisión');
  assert.equal(submittedMessage({ status: 'ADMIN_PENDING', subject_role: 'supervisor' }, true), 'Corrección enviada a administración');
  assert.equal(submittedMessage(undefined, true), 'Corrección enviada');
  assert.equal(decisionMessage('APPROVED', true), 'Decisión registrada: aprobada');
  assert.equal(decisionMessage('APPROVED', false), 'Decisión registrada: aprobada y enviada a administración');
  assert.equal(decisionMessage('CHANGES', false), 'Decisión registrada: corrección solicitada');
  assert.equal(decisionMessage('REJECTED', true), 'Decisión registrada: rechazada');
  assert.equal(decisionMessage('REQUEST_CANCEL', false), 'Cancelación solicitada');
});

test('la ayuda del motivo muestra el mínimo, el contador y lo que falta', () => {
  assert.equal(reasonHint('ok', 3, 2000), 'Mínimo 3 caracteres · 2/2000 · faltan 1');
  assert.equal(reasonHint('Motivo', 3, 2000), 'Mínimo 3 caracteres · 6/2000');
  assert.equal(reasonHint('  a  ', 3, 2000), 'Mínimo 3 caracteres · 5/2000 · faltan 2');
  assert.equal(decisionReasonMissing('  ', true), true);
  assert.equal(decisionReasonMissing('  ', false), false);
  assert.equal(decisionReasonMissing(' ok ', false), true);
  assert.equal(decisionReasonMissing(' Sí. ', true), false);
});
