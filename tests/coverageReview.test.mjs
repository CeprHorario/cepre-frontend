import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageDecision, documentLabel, noticeOpensRequests } from '../src/features/operations/coverageReview.ts';
import { noteTargets } from '../src/features/partes/model.ts';

test('aprobar no exige motivo; rechazar sí, y ambos conservan la versión leída', () => {
  assert.deepEqual(coverageDecision({ version: 4 }, 'AUTHORIZED', ' '), { expectedVersion: 4, status: 'AUTHORIZED', reason: 'Reemplazo aprobado; documento pendiente del docente' });
  assert.equal(coverageDecision({ version: 4 }, 'AUTHORIZED', ' Avisó por teléfono ').reason, 'Avisó por teléfono');
  assert.throws(() => coverageDecision({ version: 4 }, 'REJECTED', 'no'), /motivo del rechazo/);
});
test('el documento es un pendiente del titular, aparte de la aprobación', () => {
  assert.equal(documentLabel({ titular: 'Ana', documentStatus: null }), 'Falta que el titular lo adjunte');
  assert.equal(documentLabel({ titular: 'Ana', documentStatus: 'ADMIN_PENDING' }), 'Presentado, pendiente de tu permiso');
  assert.equal(documentLabel({ titular: null, documentStatus: null }), 'Sin docente titular');
});
test('el aviso de reemplazo lleva al admin y al titular a Solicitudes; los demás, a Partes', () => {
  assert.equal(noticeOpensRequests('part.replacement.proposed', 'administrador'), true);
  assert.equal(noticeOpensRequests('part.replacement.proposed', 'supervisor'), false);
  assert.equal(noticeOpensRequests('part.replacement.document', 'profesor'), true);
  assert.equal(noticeOpensRequests('part.emergency.registered', 'administrador'), false);
  assert.equal(noticeOpensRequests('REPLACEMENT_APPROVED', 'profesor'), true);
});
test('la observación solo distingue titular y reemplazante cuando hay reemplazo', () => {
  const base = { titularTeacherId: 'a', effectiveTeacherId: null, coverages: [] };
  const labels = (record, notes) => noteTargets(record, notes).map(t => t.label);
  assert.deepEqual(labels(base), ['Docente', 'Alumno', 'Aula']);
  assert.deepEqual(labels({ ...base, effectiveTeacherId: 'a' }), ['Docente', 'Alumno', 'Aula']);
  assert.deepEqual(labels({ ...base, effectiveTeacherId: 'b' }), ['Reemplazante', 'Titular', 'Alumno', 'Aula']);
  assert.deepEqual(labels({ ...base, coverages: [{ kind: 'TEACHER', status: 'PENDING' }] }), ['Reemplazante', 'Titular', 'Alumno', 'Aula']);
  assert.deepEqual(labels({ ...base, coverages: [{ kind: 'MONITOR', status: 'AUTHORIZED' }] }), ['Docente', 'Alumno', 'Aula']);
  // Una nota previa del titular sigue siendo editable aunque se revierta el reemplazo.
  assert.deepEqual(labels(base, [{ target: 'TITULAR' }]), ['Docente', 'Titular', 'Alumno', 'Aula']);
});
