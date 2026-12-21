import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiErrorMessage } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Field, Textarea } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Overlay';
import { limaTime } from '@/features/partes/model';
import { coverageDecision, documentLabel, type CoverageReviewPage, type CoverageReviewRow } from './coverageReview';
import { useOperations } from './useOperations';

const LIMIT = 10;

/** Reemplazos registrados en el parte sin solicitud previa: administración aprueba, el titular adjunta el documento. */
export function CoverageReviewPanel() {
  const op = useOperations(), cache = useQueryClient();
  const [page, setPage] = useState(1), [row, setRow] = useState<CoverageReviewRow | null>(null);
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: [...op.scope, 'coverage-review', page],
    queryFn: ({ signal }) => op.read<CoverageReviewPage>('coverage-review', { page, limit: LIMIT }, signal),
    enabled: op.context?.role === 'administrador',
  });
  async function decide(status: 'AUTHORIZED' | 'REJECTED') {
    if (!row) return;
    setError('');
    setBusy(true);
    try {
      await api.post(`/class-session-records/replacements/${row.coverageId}/resolve`, coverageDecision(row, status, reason), { headers: op.headers });
      setRow(null);
      setPage(1);
    } catch (e) {
      setError(e instanceof Error && !('response' in e) ? e.message : apiErrorMessage(e));
    } finally {
      setBusy(false);
      await cache.invalidateQueries({ queryKey: op.scope });
      await cache.invalidateQueries({ queryKey: ['parts'] });
    }
  }
  if (list.isError) return <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">No se pudieron cargar los reemplazos por aprobar. {apiErrorMessage(list.error)}</p>;
  if (!list.data?.total) return null;
  const { data, total, pending } = list.data;
  return <section aria-label="Reemplazos registrados en el parte" className="rounded-xl border border-amber-200 bg-amber-50 p-5">
    <h2 className="font-bold">Reemplazos registrados en el parte</h2>
    <p className="mt-1 text-sm">{pending ? `${pending} por aprobar. ` : 'Ninguno por aprobar. '}{total - pending} {total - pending === 1 ? 'aprobado' : 'aprobados'} sin documento del titular.</p>
    <ul className="mt-3 space-y-2">{data.map(item => <li key={item.coverageId} data-coverage={item.coverageId} data-state={item.status} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 text-sm">
      <div className="min-w-0">
        <strong className="block">{item.classroom} · {item.course}</strong>
        <span className="block">{item.date.slice(0, 10).split('-').reverse().join('/')} · {item.period}º bloque · {limaTime(item.start)}–{limaTime(item.end)} · {item.mode === 'EMERGENCY' ? 'Emergencia' : 'Reemplazo normal'}</span>
        <span className="block">Titular: {item.titular ?? 'Sin titular'} · Reemplaza: {item.replacement}</span>
        <span className="block text-xs text-ink-500">Documento: {documentLabel(item)}</span>
      </div>
      {item.status === 'PENDING'
        ? <Button size="sm" onClick={() => { setRow(item); setReason(''); setError(''); }}>Revisar reemplazo</Button>
        : <span className="text-xs font-semibold text-ink-500">Aprobado</span>}
    </li>)}</ul>
    {total > LIMIT && <nav className="mt-3 flex items-center justify-end gap-3 text-sm" aria-label="Paginación de reemplazos registrados"><Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</Button><span>Página {page}</span><Button size="sm" variant="secondary" disabled={page * LIMIT >= total} onClick={() => setPage(page + 1)}>Siguiente</Button></nav>}
    <Dialog open={!!row} onClose={() => { if (!busy) setRow(null); }} title="Aprobar reemplazo">
      {row && <div className="space-y-4 text-sm">
        <p>{row.replacement} reemplaza a {row.titular ?? 'un bloque sin titular'} en {row.classroom}, {row.course}, {row.period}º bloque ({limaTime(row.start)}–{limaTime(row.end)}).</p>
        <p>Lo registró {row.requestedBy ?? 'una cuenta del proceso'}: «{row.reason}».</p>
        <p className="rounded-lg bg-amber-50 p-3">Al aprobar, el reemplazo queda autorizado y el documento sigue pendiente del lado del docente titular.{row.started ? ' El bloque ya tiene horas registradas: si lo rechazas, se conservan y debes corregir el parte.' : ' Si lo rechazas, el bloque vuelve a «Sin registrar».'}</p>
        <Field label="Motivo (obligatorio para rechazar)">{p => <Textarea {...p} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} />}</Field>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="danger" disabled={busy || reason.trim().length < 3} onClick={() => void decide('REJECTED')}>Rechazar reemplazo</Button>
          <Button disabled={busy} onClick={() => void decide('AUTHORIZED')}>Aprobar reemplazo</Button>
        </div>
      </div>}
    </Dialog>
  </section>;
}
