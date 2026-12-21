import type { WorkBlock } from './useOperations';

export interface CoverageReviewRow {
  coverageId: number; recordId: number; version: number;
  status: 'PENDING' | 'AUTHORIZED'; mode: 'PLANNED' | 'EMERGENCY';
  date: string; period: number; start: string; end: string; started: boolean;
  classroom: string; course: string; titular: string | null; replacement: string;
  requestedBy: string | null; requestedAt: string; reason: string; documentStatus: string | null;
}
export interface CoverageReviewPage { data: CoverageReviewRow[]; total: number; pending: number; page: number; limit: number }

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

type ReplacementNotice = { id: string; kind?: string; resolved_at: string | null; obsolete?: boolean };
const replacementNotices = (list: ReplacementNotice[] | undefined) =>
  (list ?? []).filter(n => n.kind?.startsWith('part.replacement.')).map(n => `${n.id}:${n.resolved_at ?? ''}:${n.obsolete ? 1 : 0}`).sort().join('|');
/** Un aviso de reemplazo nuevo, resuelto o retirado significa que otra cuenta pudo decidir una cobertura. */
export function replacementNoticesChanged(previous: ReplacementNotice[] | undefined, next: ReplacementNotice[]) {
  return previous !== undefined && replacementNotices(previous) !== replacementNotices(next);
}

/** `source`, `mode` and `recordIds` are optional: older responses only list approved requests. */
export interface TeachingReplacement {id:string;date:string;blocks:(WorkBlock & {date?:string;meet?:string|null;classroom?:string|null})[];meet:string|null;classroom:string|null;source?:'REQUEST'|'PART';mode?:'PLANNED'|'EMERGENCY';recordIds?:number[]}
/** «Solicitud aprobada», «Desde el parte · Emergencia», «Desde el parte · Reemplazo normal». */
export function replacementOrigin(row:Pick<TeachingReplacement,'source'|'mode'>){
  if(row.source!=='PART')return row.source==='REQUEST'?'Solicitud aprobada':'Reemplazo autorizado';
  return `Desde el parte${row.mode==='EMERGENCY'?' · Emergencia':row.mode==='PLANNED'?' · Reemplazo normal':''}`;
}
