import type { Operation, OperationDraft, OperationalConfig, PartEditor, PartRecord, PersonKind, RecordDraft } from "./types.ts";
import type { PartObservation } from './ObservationsEditor.tsx';
export function monitorDisplayName(records: PartRecord[]) {
  return [...new Set(records.map(record => record.coverages?.find(c=>c.kind==='MONITOR'&&c.status==='AUTHORIZED')?.personSnapshot.name || record.effectiveSnapshot?.MONITOR?.name || record.snapshot?.monitor?.name || record.snapshot?.monitor?.email || 'Sin monitor'))].join(' / ') || 'Sin monitor';
}
export const editorFields: Record<PartEditor, (keyof RecordDraft)[]> = { hours: ['actualStart', 'actualEnd'], state: ['classState', 'replacementEmail'], observations: ['structuredObservations'] };
export function editorDraft(base: PartRecord, draft: RecordDraft, editor: PartEditor) {
  const original = toDraft(base);
  return { ...original, ...Object.fromEntries(editorFields[editor].map(key => [key, draft[key]])), reason: draft.reason } as RecordDraft;
}

export const academicDate = (date: string) => date.slice(0, 10);
export const limaDate = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const limaTime = (instant: string | null) => instant ? new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant)) : "";
/** «21/12/2026 19:30»: instante real en Lima, 24 h y sin segundos. */
export function limaStamp(value: string | null | undefined) {
  return value ? `${limaDate(new Date(value)).split("-").reverse().join("/")} ${limaTime(value)}` : "—";
}
const ROLE_LABEL: Record<string, string> = { monitor: "monitor", supervisor: "supervisión", administrador: "administración" };
/** Cuenta beneficiaria de una habilitación sin exponer su UUID. */
export function grantAccountLabel(accountId: string, record: Pick<PartRecord, "eligibleGrantAccounts" | "monitorAccountId"> | null | undefined, grant?: { accountEmail?: string | null; accountRole?: string | null }) {
  if (grant?.accountEmail) return grant.accountRole ? `${grant.accountEmail} · ${ROLE_LABEL[grant.accountRole] ?? grant.accountRole}` : grant.accountEmail;
  const account = record?.eligibleGrantAccounts?.find(a => a.id === accountId);
  if (account) return `${account.email} · ${ROLE_LABEL[account.role] ?? account.role}`;
  if (accountId === record?.monitorAccountId) return "Monitor del parte";
  return record?.eligibleGrantAccounts ? "Cuenta ya no asignada al parte" : "Cuenta habilitada";
}
export function limaInstant(date: string, time: string) {
  if (!time) return null;
  if (!/^\d{2}:\d{2}$/.test(time) || Number(time.slice(0, 2)) > 23 || Number(time.slice(3)) > 59) throw new Error("Hora inválida");
  return `${academicDate(date)}T${time}:00-05:00`;
}
export function toDraft(record: PartRecord): RecordDraft {
  return { structuredObservations: record.structuredObservations ?? [], classState: record.classState ?? '', actualStart: limaTime(record.actualStart), actualEnd: limaTime(record.actualEnd), teachingStatus: record.teachingStatus,
    titularOutcome: record.titularOutcome, effectiveTeacherId: record.effectiveTeacherId ?? "", effectiveMonitorId: record.effectiveMonitorId ?? "", replacementEmail: "", incidents: record.incidents ?? "", reason: "" };
}
/**
 * Solo envía la intención del editor. Una propuesta RN/RE es una operación propia:
 * correo + estado + clave idempotente, sin arrastrar horas o notas de la fila.
 * `requiresReason` cubre administración y habilitación excepcional de M/S.
 */
export const RN_EMAIL_REQUIRED = "Elige el docente reemplazante.";
export const RN_EMAIL_INVALID = "El reemplazante elegido no tiene un correo válido.";
/**
 * RN sin cobertura previa necesita el correo del reemplazante (la propuesta).
 * Con una cobertura RN pendiente o autorizada, el estado ya figura y el correo es opcional.
 */
export function replacementEmailError(base: Pick<PartRecord, 'coverages'>, draft: Pick<RecordDraft, 'classState' | 'replacementEmail'>) {
  const email = draft.replacementEmail.trim();
  if (email) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "" : RN_EMAIL_INVALID;
  if (draft.classState !== 'RN') return "";
  const covered = (base.coverages ?? []).some(c => c.kind === 'TEACHER' && c.mode === 'PLANNED' && (c.status === 'PENDING' || c.status === 'AUTHORIZED'));
  return covered ? "" : RN_EMAIL_REQUIRED;
}
export function updatePayload(base: PartRecord, draft: RecordDraft, admin: boolean, requiresReason = admin, operationId?: string) {
  const email = draft.replacementEmail.trim().toLowerCase();
  const body: Record<string, unknown> = { expectedVersion: base.version };
  if (JSON.stringify(toDraft(base).classState) !== JSON.stringify(draft.classState) || email) {
    const invalid = replacementEmailError(base, draft);
    if (invalid) throw new Error(invalid);
  }
  if (email) {
    if (draft.classState !== 'RN' && draft.classState !== 'RE') throw new Error("Selecciona RN o RE para proponer un reemplazo.");
    const original = toDraft(base);
    const extra = Object.keys(original).filter(key => !['reason', 'replacementEmail', 'classState'].includes(key) && JSON.stringify(original[key as keyof RecordDraft]) !== JSON.stringify(draft[key as keyof RecordDraft]));
    if (extra.length) throw new Error("Guarda horas, estado y notas por separado; la propuesta de reemplazo es una operación propia.");
    body.classState = draft.classState;
    body.replacementEmail = email;
    body.operationId = operationId ?? crypto.randomUUID();
    if (requiresReason) { requireReason(draft.reason); body.reason = draft.reason.trim(); }
    return body;
  }
  const original = toDraft(base);
  const changed = Object.keys(original).filter(key => key !== "reason" && key !== "replacementEmail" && JSON.stringify(original[key as keyof RecordDraft]) !== JSON.stringify(draft[key as keyof RecordDraft]));
  for (const key of changed as (keyof RecordDraft)[]) {
    if (key === 'structuredObservations') { body.structuredObservations = draft.structuredObservations.map(({id,target,description,firstName,lastName})=>({id,target,description,...(target==='STUDENT'?{firstName,lastName}:{})})); continue; }
    if (key === 'incidents' && !admin) continue;
    if (key === 'teachingStatus' || key === 'titularOutcome') continue;
    if (key === 'classState') { if (!draft.classState) throw new Error('Sin registrar es solo el estado inicial. Selecciona un estado.'); body.classState = draft.classState; if (draft.classState === 'SD') { body.actualStart = null; body.actualEnd = null; } continue; }
    if (!admin && key.startsWith('effective')) continue;
    body[key] = key === "actualStart" || key === "actualEnd" ? limaInstant(base.date, draft[key]) : key.startsWith("effective") ? draft[key] || null : draft[key];
  }
  if (requiresReason) { requireReason(draft.reason); body.reason = draft.reason.trim(); }
  return body;
}
const STATE_LABEL: Record<string, string> = { N: 'N · Normal', T: 'T · Tardanza', SD: 'SD · Sin docente', RN: 'RN · Reemplazo normal', RE: 'RE · Reemplazo de emergencia' };
/** H01: si el servidor registró otro estado que el pedido, explica por qué en vez de «Cambios guardados». */
export function savedStateNotice(requested: string, saved: Pick<PartRecord, 'classState' | 'actualStart' | 'timingPolicy'>) {
  if (!saved.classState || saved.classState === requested) return "";
  const tolerance = saved.timingPolicy?.latenessToleranceMinutes;
  const limit = tolerance === undefined ? 'la tolerancia' : `la tolerancia de ${tolerance} min`;
  const start = limaTime(saved.actualStart);
  if (saved.classState === 'T' && saved.timingPolicy?.automaticLateness && start) return `Se registró T · Tardanza automáticamente: el inicio real ${start} supera ${limit}.`;
  if (saved.classState === 'N' && requested === 'T' && start) return `Se registró N · Normal automáticamente: el inicio real ${start} está dentro de ${limit}.`;
  return `Se registró ${STATE_LABEL[saved.classState] ?? saved.classState} en lugar del estado elegido.`;
}

/** H03: respuesta de `POST /:id/emergency-request` (contrato 3 del plan). */
export interface EmergencyRequestResult { recordId?: number; requested?: boolean; duplicate?: boolean; notified?: number }
export function emergencyOutcome(result: EmergencyRequestResult | null | undefined): { kind: 'sent' | 'duplicate' | 'unreached'; message: string } {
  if (result?.duplicate && (result.notified ?? 0) > 0) return { kind: 'sent', message: 'Aviso enviado a los destinatarios que aún no lo tenían.' };
  if (result?.duplicate) return { kind: 'duplicate', message: 'Ya enviaste este aviso; supervisión ya lo tiene.' };
  if (result?.notified === 0) return { kind: 'unreached', message: 'No hay destinatarios activos para este aviso; comunícate con supervisión por otro medio.' };
  return { kind: 'sent', message: 'Aviso enviado a supervisión y administración.' };
}

/** H07: anular y restaurar actúan solo sobre destinos marcados; el reemplazo conserva el parte abierto como respaldo. */
export const CANCEL_TARGETS_REQUIRED = "Marca al menos un parte en «Destinos de operación» para anular o restaurar.";
export function operationTargetsFor<T>(action: Operation, marked: T[], open: T | null): T[] {
  if (action === 'cancel' || action === 'restore') return [...marked];
  return marked.length ? [...marked] : open ? [open] : [];
}
export function consecutiveBlocks(rows: PartRecord[], base: PartRecord, kind: PersonKind) {
  const ordered = rows.filter(r => r.classId === base.classId && r.shiftId === base.shiftId && r.date === base.date && (kind === 'MONITOR' || r.courseId === base.courseId)).sort((a, b) => a.period - b.period);
  let first = ordered.findIndex(r => r.id === base.id), last = first;
  if (first < 0) return [base];
  while (first > 0 && ordered[first - 1].period === ordered[first].period - 1) first--;
  while (last + 1 < ordered.length && ordered[last + 1].period === ordered[last].period + 1) last++;
  return ordered.slice(first, last + 1);
}

/** H09: «Observado» exige un comentario de al menos 10 caracteres. */
export const OBSERVED_MIN = 10;
export function reviewCommentError(result: string, comments: string) {
  return result === 'OBSERVED' && comments.trim().length < OBSERVED_MIN ? `Escribe un comentario de al menos ${OBSERVED_MIN} caracteres para marcar el parte como observado.` : "";
}

/** H16: errores por campo de la configuración operativa. */
export function configErrors(draft: Pick<OperationDraft, 'enabled' | 'startsOn' | 'endsOn'>) {
  const errors: { startsOn?: string; endsOn?: string } = {};
  if (draft.enabled && !draft.startsOn) errors.startsOn = "Para habilitar la generación indica la fecha de inicio.";
  if (draft.enabled && !draft.endsOn) errors.endsOn = "Para habilitar la generación indica la fecha de fin.";
  if (draft.startsOn && draft.endsOn && draft.endsOn < draft.startsOn) errors.endsOn = "La fecha de fin debe ser igual o posterior a la fecha de inicio.";
  return errors;
}

/** H21: `datetime-local` en hora de Lima ('YYYY-MM-DDTHH:MM'). */
export function limaLocalInput(now: number) {
  return `${limaDate(new Date(now))}T${limaTime(new Date(now).toISOString())}`;
}
export function grantExpiryError(expiresAt: string, now: number) {
  if (!expiresAt) return "";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(expiresAt)) return "Define un vencimiento válido en hora de Lima.";
  return Date.parse(`${expiresAt}:00-05:00`) <= now ? "El vencimiento debe ser posterior a la hora actual (hora de Lima)." : "";
}

/** H27: «Fin» no ofrece horas anteriores al inicio; conserva el valor ya fijado para no perder datos. */
export function endTimeOptions(options: string[], start: string, current: string) {
  return start ? options.filter(time => time >= start || time === current) : options;
}

/** H28: orden natural en español (B-101 < B-102 < B-110). */
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const naturalCompare = (a: string, b: string) => collator.compare(a, b);
export function sortByLabel<T>(entries: [T, string][]) {
  return [...entries].sort((a, b) => collator.compare(a[1], b[1]));
}
/** H18: «Ningún parte seleccionado», «1 parte seleccionado», «N partes seleccionados». */
export function selectedPartsLabel(n: number) {
  return n === 0 ? "Ningún parte seleccionado" : n === 1 ? "1 parte seleccionado" : `${n} partes seleccionados`;
}

export function requireReason(reason: string) {
  if (reason.trim().length < 3 || reason.length > 2000) throw new Error("El motivo debe tener entre 3 y 2000 caracteres.");
}
export function editStartsAt(record: PartRecord) {
  return record.editOpensAt ? Date.parse(record.editOpensAt) : Date.parse(record.scheduledStart) - (record.period === 1 ? 5 * 60_000 : 0);
}
export function ordinaryWritable(record: PartRecord, accountId: string, now: number) {
  return record.monitorAccountId === accountId && !record.deletedAt && now >= editStartsAt(record) && now < Date.parse(record.editDeadline);
}
export function validateRange(from: string, to: string) {
  const span = Date.parse(to) - Date.parse(from);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !Number.isFinite(span) || span < 0 || span > 93 * 86400000) throw new Error("El rango debe ser válido y no superar 93 días.");
}
/** Quien no cubre el bloque con su disponibilidad se ofrece marcado (OUTSIDE solo llega en jornada adelantada). */
export function availabilityNote(availability?: string) {
  return availability === 'UNREGISTERED' ? 'disponibilidad sin registrar' : availability === 'OUTSIDE' ? 'fuera de su disponibilidad registrada' : '';
}
export function candidateLabel(person: { name: string; email: string; availability?: string }) {
  const note = availabilityNote(person.availability);
  return `${person.name ? `${person.name} · ` : ''}${person.email}${note && ` · ${note}`}`;
}

/** Con reemplazante, la observación distingue a quién se refiere: cada una va al historial de su docente. */
export function noteTargets(record: Pick<PartRecord, 'titularTeacherId' | 'effectiveTeacherId' | 'coverages'>, notes: Pick<PartObservation, 'target'>[] = []) {
  const replaced = !!record.titularTeacherId && ((!!record.effectiveTeacherId && record.effectiveTeacherId !== record.titularTeacherId) || record.coverages.some(c => c.kind === 'TEACHER' && ['PENDING', 'AUTHORIZED'].includes(c.status)));
  const targets: { target: PartObservation['target']; label: string }[] = [{ target: 'TEACHER', label: replaced ? 'Reemplazante' : 'Docente' }];
  if (replaced || notes.some(note => note.target === 'TITULAR')) targets.push({ target: 'TITULAR', label: 'Titular' });
  return [...targets, { target: 'STUDENT' as const, label: 'Alumno' }, { target: 'CLASSROOM' as const, label: 'Aula' }];
}

export function operationDraft(action: Operation, record: PartRecord | null, config: OperationalConfig | null): OperationDraft {
  return { action, operationId: crypto.randomUUID(), reason: "", kind: "TEACHER", personId: "", mode: "EMERGENCY", coverageId: "", status: "AUTHORIZED", grantId: "", accountId: record?.eligibleGrantAccounts?.[0]?.id ?? record?.monitorAccountId ?? "", expiresAt: "", date: "", classId: record?.classId ?? "", hourSessionId: record ? String(record.hourSessionId) : "",
    enabled: config?.enabled ?? false, startsOn: config?.startsOn ? academicDate(config.startsOn) : "", endsOn: config?.endsOn ? academicDate(config.endsOn) : "", latenessToleranceMinutes: config?.latenessToleranceMinutes?.toString() ?? "", replacementWaitMinutes: config?.replacementWaitMinutes?.toString() ?? "", alertThresholdMinutes: config?.alertThresholdMinutes?.toString() ?? "", continuityGapMinutes: config?.continuityGapMinutes?.toString() ?? "", escalationDelayMinutes: config?.escalationDelayMinutes?.toString() ?? '' };
}
export function configPayload(config: OperationalConfig, draft: OperationDraft) {
  requireReason(draft.reason);
  const body: Record<string, string | number | boolean | null> = { expectedVersion: config.version, reason: draft.reason.trim(), enabled: draft.enabled, startsOn: draft.startsOn || null, endsOn: draft.endsOn || null };
  for (const key of ["latenessToleranceMinutes", "replacementWaitMinutes", "alertThresholdMinutes", "continuityGapMinutes"] as const) {
    const raw = draft[key]; const value = raw === "" ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 1440)) throw new Error("Los parámetros deben ser minutos enteros entre 0 y 1440, o quedar pendientes.");
    body[key] = value;
  }
  if (draft.escalationDelayMinutes !== undefined) {
    const value = draft.escalationDelayMinutes === '' ? null : Number(draft.escalationDelayMinutes);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 1440)) throw new Error('El escalado debe ser un número de minutos entre 0 y 1440, o quedar pendiente.');
    body.escalationDelayMinutes = value;
  }
  return body;
}
