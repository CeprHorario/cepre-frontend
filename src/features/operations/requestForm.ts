/** Pure rules of the replacement request form (no React), tested in tests/requestForm.test.mjs. */

export interface FormBlock { hourSessionId: number; period?: number; start: string; end: string }

/** Mínimos verificados en el backend: motivo de la solicitud (operations.dto.ts @MinLength(10)), decisiones y rechazo de coberturas (≥ 3). */
export const REQUEST_REASON_MIN = 10;
export const REQUEST_REASON_MAX = 4000;
export const DECISION_REASON_MIN = 3;
export const DECISION_REASON_MAX = 2000;

/** Un bloque terminó cuando su fin ya pasó; el backend rechaza esos bloques (`end <= now`). */
export function isFinished(block: Pick<FormBlock, 'end'>, now: number) {
  return Date.parse(block.end) <= now;
}

export function offeredShift(shifts: number[], preferred: number | undefined) {
  return preferred !== undefined && shifts.includes(preferred) ? preferred : shifts[0];
}

/**
 * Bloques que se envían.
 * - `locked` (documento de una cobertura del parte o su corrección): exactamente los bloques del parte.
 * - «Todo el turno»: todos los bloques que aún no terminaron.
 * - Parcial: la selección que sigue existiendo en las opciones de la fecha (intersección por `hourSessionId`)
 *   y que no terminó. La selección cruda se conserva para no perderla al ir y volver de fecha.
 */
export function selectedHours({ blocks, full, partial, locked, now }: { blocks: FormBlock[]; full: boolean; partial: number[]; locked?: number[] | null; now: number }): number[] {
  if (locked) return [...locked];
  const open = blocks.filter(block => !isFinished(block, now)).map(block => block.hourSessionId);
  if (full) return open;
  return open.filter(id => partial.includes(id));
}

/** Etiqueta de alcance de los documentos de cobertura: usa la regla del backend si llega; si no, no califica. */
export function coverageScopeLabel(fullCoverage: boolean | null | undefined) {
  return fullCoverage === true ? 'Bloques del parte · Todo el turno' : fullCoverage === false ? 'Bloques del parte · Cobertura parcial' : 'Bloques del parte';
}

/** Una solicitud ligada a una cobertura del parte (documento o su corrección) no cambia fecha, salón, bloques ni reemplazante. */
export function isCoverageLocked(coverage: unknown, existing: { coverage_operation_id?: string | null } | null | undefined) {
  return !!coverage || !!existing?.coverage_operation_id;
}

/** La fecha pasada solo se acepta en documentos de cobertura (incluida su corrección). */
export function requestDateError(date: string, today: string, locked: boolean) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Selecciona la fecha del reemplazo';
  if (!locked && date < today) return 'Selecciona una fecha actual o futura';
  return undefined;
}

/** La consulta exacta distingue confirmación pendiente/error de una ausencia confirmada. */
export function checkedCandidate<T extends { id: string }>(candidate: string, query: { data?: { data: T[] }; isSuccess: boolean; fetchStatus: string }) {
  if (!candidate || !query.isSuccess || query.fetchStatus !== 'idle' || !query.data) return undefined;
  return query.data.data.find(person => person.id === candidate) ?? null;
}

export function decisionReasonMissing(reason: string, required: boolean) {
  const length = reason.trim().length;
  return (required || length > 0) && length < DECISION_REASON_MIN;
}

/** Aprobar admite un motivo vacío; cualquier motivo escrito debe cumplir el mínimo. */
export function coverageDecision(row: { version: number }, status: 'AUTHORIZED' | 'REJECTED', reason: string) {
  const text = reason.trim();
  if (decisionReasonMissing(text, status === 'REJECTED')) {
    throw new Error(status === 'REJECTED' ? 'Indica el motivo del rechazo.' : `Escribe un motivo de al menos ${DECISION_REASON_MIN} caracteres.`);
  }
  return { expectedVersion: row.version, status, reason: text || 'Reemplazo aprobado; documento pendiente del docente' };
}

/** Confirmación según el destinatario real de la solicitud guardada. */
export function submittedMessage(saved: { status?: string; subject_role?: string } | null | undefined, correction: boolean) {
  const target = saved?.status === 'ADMIN_PENDING' ? 'administración' : saved?.status === 'PENDING' ? (saved.subject_role === 'monitor' ? 'supervisión' : 'coordinación') : null;
  const head = correction ? 'Corrección enviada' : 'Solicitud enviada';
  return target ? `${head} a ${target}` : head;
}

/** Confirmación de una decisión sobre una solicitud. */
export function decisionMessage(action: string, admin: boolean) {
  const label: Record<string, string> = {
    APPROVED: admin ? 'aprobada' : 'aprobada y enviada a administración',
    CHANGES: 'corrección solicitada',
    REJECTED: 'rechazada',
    APPROVE_CANCEL: 'cancelación autorizada',
    REJECT_CANCEL: 'cancelación rechazada',
  };
  if (action === 'REQUEST_CANCEL') return 'Cancelación solicitada';
  return `Decisión registrada: ${label[action] ?? 'guardada'}`;
}

/** Ayuda de un motivo con mínimo: «Mínimo 3 caracteres · 1/2000». */
export function reasonHint(text: string, min: number, max: number) {
  const length = text.trim().length;
  return `Mínimo ${min} caracteres · ${text.length}/${max}${length < min ? ` · faltan ${min - length}` : ''}`;
}
