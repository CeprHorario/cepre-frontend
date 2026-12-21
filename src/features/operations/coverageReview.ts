export interface CoverageReviewRow {
  coverageId: number; recordId: number; version: number;
  status: 'PENDING' | 'AUTHORIZED'; mode: 'PLANNED' | 'EMERGENCY';
  date: string; period: number; start: string; end: string; started: boolean;
  classroom: string; course: string; titular: string | null; replacement: string;
  requestedBy: string | null; requestedAt: string; reason: string; documentStatus: string | null;
}
export interface CoverageReviewPage { data: CoverageReviewRow[]; total: number; pending: number; page: number; limit: number }

/** Aprobar no exige escribir un motivo; rechazar sí. */
export function coverageDecision(row: Pick<CoverageReviewRow, 'version'>, status: 'AUTHORIZED' | 'REJECTED', reason: string) {
  const text = reason.trim();
  if (status === 'REJECTED' && text.length < 3) throw new Error('Indica el motivo del rechazo.');
  return { expectedVersion: row.version, status, reason: text.length < 3 ? 'Reemplazo aprobado; documento pendiente del docente' : text };
}

/** El documento es un pendiente del titular, independiente de la aprobación. */
export function documentLabel(row: Pick<CoverageReviewRow, 'documentStatus' | 'titular'>) {
  if (!row.titular) return 'Sin docente titular';
  if (!row.documentStatus) return 'Falta que el titular lo adjunte';
  return ({ PENDING: 'En revisión de coordinación', ADMIN_PENDING: 'Presentado, pendiente de tu permiso', CHANGES: 'Devuelto para corregir', APPROVED: 'Aprobado' } as Record<string, string>)[row.documentStatus] ?? 'Sin documento vigente';
}

/** Los avisos de reemplazo se atienden en Solicitudes; el resto de avisos de partes, en Partes. */
export function noticeOpensRequests(kind: string | undefined, role: string) {
  if (!kind?.startsWith('part.')) return true;
  return kind === 'part.replacement.document' || (kind === 'part.replacement.proposed' && role === 'administrador');
}
