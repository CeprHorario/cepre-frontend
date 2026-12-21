import test from 'node:test';
import assert from 'node:assert/strict';
import { documentLabel, noticeOpensRequests, replacementNoticesChanged } from '../src/features/operations/coverageReview.ts';
import { coverageDecision } from '../src/features/operations/requestForm.ts';
import { incidenceEventLabel } from '../src/features/incidencias/eventLabels.ts';
import { candidateLabel, noteTargets } from '../src/features/partes/model.ts';

test('aprobar no exige motivo; rechazar sí, y ambos conservan la versión leída', () => {
  assert.deepEqual(coverageDecision({ version: 4 }, 'AUTHORIZED', ' '), { expectedVersion: 4, status: 'AUTHORIZED', reason: 'Reemplazo aprobado; documento pendiente del docente' });
  assert.equal(coverageDecision({ version: 4 }, 'AUTHORIZED', ' Avisó por teléfono ').reason, 'Avisó por teléfono');
  assert.throws(() => coverageDecision({ version: 4 }, 'AUTHORIZED', ' no '), /al menos 3 caracteres/);
  assert.throws(() => coverageDecision({ version: 4 }, 'REJECTED', 'no'), /motivo del rechazo/);
  assert.deepEqual(coverageDecision({ version: 4 }, 'REJECTED', ' Sin aviso '), { expectedVersion: 4, status: 'REJECTED', reason: 'Sin aviso' });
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
test('el candidato sin disponibilidad cargada se ofrece marcado', () => {
  const person = { name: 'Ana', email: 'ana@test.invalid' };
  assert.equal(candidateLabel(person), 'Ana · ana@test.invalid');
  assert.equal(candidateLabel({ ...person, name: '', availability: 'COVERS' }), 'ana@test.invalid');
  assert.equal(candidateLabel({ ...person, availability: 'UNREGISTERED' }), 'Ana · ana@test.invalid · disponibilidad sin registrar');
  assert.equal(candidateLabel({ ...person, availability: 'OUTSIDE' }), 'Ana · ana@test.invalid · fuera de su disponibilidad registrada');
});
test('el historial de la incidencia se lee en español y no oculta códigos nuevos', () => {
  assert.equal(incidenceEventLabel('NO_TEACHER_CORRECTED'), 'El parte ya no figura sin docente');
  assert.equal(incidenceEventLabel('OTRO'), 'OTRO');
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

test('un aviso de reemplazo resuelto por otra sesión refresca el panel; los demás avisos no', () => {
  const proposed = { id: 'a', kind: 'part.replacement.proposed', resolved_at: null };
  const other = { id: 'b', kind: 'request.created', resolved_at: null };
  assert.equal(replacementNoticesChanged(undefined, [proposed]), false);
  assert.equal(replacementNoticesChanged([proposed, other], [other, proposed]), false);
  assert.equal(replacementNoticesChanged([proposed], [proposed, { ...other, id: 'c' }]), false);
  assert.equal(replacementNoticesChanged([proposed], [{ ...proposed, resolved_at: '2026-12-21T19:00:00Z' }]), true);
  assert.equal(replacementNoticesChanged([proposed], []), true);
  assert.equal(replacementNoticesChanged([], [{ id: 'd', kind: 'part.replacement.resolved', resolved_at: null }]), true);
});
