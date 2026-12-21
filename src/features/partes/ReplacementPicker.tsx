import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { useDebounced } from '@/lib/useDebounced';
import { availabilityNote, candidateLabel } from './model';
import { createPartsApi } from './service';
import type { PartRecord, Person } from './types';

/** Docentes del curso libres en el bloque. El servidor filtra y vuelve a validar al guardar. */
export function ReplacementPicker({ record, process, value, disabled, onChange }: { record: PartRecord; process: string; value: string; disabled: boolean; onChange: (email: string) => void }) {
  const { user } = useAuth();
  const [search, setSearch] = useState(''), [page, setPage] = useState(1), [chosen, setChosen] = useState<Person | null>(null);
  const term = useDebounced(search.trim());
  const list = useQuery({
    queryKey: ['parts', 'replacement-candidates', user?.id, process, record.id, record.version, term, page],
    queryFn: ({ signal }) => createPartsApi(process, user!.id).people(record.id, 'TEACHER', term, page, signal),
    enabled: !!user, retry: false,
  });
  const people = list.data?.data ?? [], total = list.data?.total ?? 0;
  const picked = people.find(person => person.email === value) ?? (chosen?.email === value ? chosen : null);
  return <div aria-busy={list.isFetching}>
    <label>Buscar docente de {record.snapshot.course ?? 'este curso'}<input type="search" maxLength={100} placeholder="Nombre o correo" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
    <label>Docente reemplazante<select value={value} disabled={disabled || list.isPending} onChange={event => { setChosen(people.find(person => person.email === event.target.value) ?? null); onChange(event.target.value); }}>
      <option value="">{list.isPending ? 'Buscando docentes disponibles…' : 'Selecciona un docente disponible'}</option>
      {value && !people.some(person => person.email === value) && <option value={value}>{picked ? candidateLabel(picked) : value}</option>}
      {people.map(person => <option key={person.id} value={person.email}>{candidateLabel(person)}</option>)}
    </select></label>
    {list.isError ? <p role="alert">No se pudieron cargar los docentes. {apiErrorMessage(list.error)}</p>
      : list.data && <p role="status">{total ? `${total} ${total === 1 ? 'docente libre' : 'docentes libres'} en este bloque.` : term ? 'Ningún docente libre coincide con la búsqueda.' : 'No hay docentes de este curso libres en este bloque.'}</p>}
    {picked && availabilityNote(picked.availability) && <p>{picked.availability === 'OUTSIDE' ? 'Este bloque está fuera de la disponibilidad que registró.' : 'Este docente todavía no registró su disponibilidad.'} No tiene cruces de horario, pero confirma que puede asistir.</p>}
    {total > 25 && <p><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button> Página {page} <button type="button" disabled={page * 25 >= total} onClick={() => setPage(page + 1)}>Siguiente</button></p>}
  </div>;
}
