import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FiCalendar, FiRepeat } from 'react-icons/fi';
import { api, apiErrorMessage } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Overlay';
import { Spinner } from '@/components/ui/Spinner';
import { formatDay, plural } from '@/lib/format';
import { limaDate, limaTime } from './model';
import type { PartContext } from './types';

type BlockedReason='GENERATION_DISABLED'|'NO_SCHEDULES'|'OUT_OF_PERIOD'|'CURRENT_NOT_GENERATED'|'ALREADY_GENERATED'|'DEADLINE_PASSED';
interface Planning {
  current: {from:string;to:string;generated:boolean;advancedWeekday:number|null;sunday:string};
  next: {from:string;to:string;sunday:string;cutoff:string;weekday:number|null;version:number;generated:boolean;canChoose:boolean;
    /** H15: causa informativa; no cambia `canChoose` (contrato 8 del plan). */
    blockedReason?:BlockedReason|null;period?:{startsOn:string|null;endsOn:string|null};
    days:{weekday:number;label:string;academicDate:string;cutoff:string;canChoose:boolean;reason?:BlockedReason}[]};
  /** H30: partes creados por el adelanto, si el servidor los informa. */
  created?:number;
}
// H19: dd/mm/aaaa, igual que el resto de la aplicación.
const display=(date:string)=>formatDay(date.slice(0,10));
const WEEKDAYS=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const DAY_REASON:Record<BlockedReason,string>={GENERATION_DISABLED:'generación deshabilitada',NO_SCHEDULES:'sin horario',OUT_OF_PERIOD:'fuera del periodo',CURRENT_NOT_GENERATED:'falta generar la semana actual',ALREADY_GENERATED:'semana ya generada',DEADLINE_PASSED:'plazo vencido'};

/** H15: un mensaje por causa, con la acción que corresponde. */
function planningMessage(next:Planning['next']):{text:string;configure:boolean}|null{
  const period=next.period, ends=period?.endsOn?display(period.endsOn):null, starts=period?.startsOn?display(period.startsOn):null;
  switch(next.blockedReason){
    case 'GENERATION_DISABLED':return {text:'La generación de partes está deshabilitada. Habilítala en Configuración operativa para adelantar un día.',configure:true};
    case 'NO_SCHEDULES':return {text:'No hay horarios programados de lunes a sábado en este proceso: no hay jornadas que adelantar.',configure:false};
    case 'OUT_OF_PERIOD':return {text:`La próxima semana (${display(next.from)} — ${display(next.to)}) está fuera del periodo operativo${starts&&ends?` (del ${starts} al ${ends})`:ends?` (termina el ${ends})`:''}. Amplía el periodo en Configuración operativa.`,configure:true};
    case 'CURRENT_NOT_GENERATED':return {text:'Genera primero los partes de la semana actual para habilitar el adelanto.',configure:false};
    case 'ALREADY_GENERATED':return {text:'Los partes de la próxima semana ya fueron generados; el adelanto ya no puede cambiarse.',configure:false};
    case 'DEADLINE_PASSED':return {text:'Venció el plazo de todos los días de la próxima semana: cada día se elige hasta una hora antes de su primer bloque del domingo.',configure:false};
    default:return null;
  }
}
function plusDays(date:string,days:number){const d=new Date(`${date.slice(0,10)}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}

export function WeeklyPartsPlanner({ context, onConfigure }: { context: PartContext; onConfigure: () => void }) {
  const cache=useQueryClient();
  const scope = ['parts', context.accountId, context.process];
  const key = [...scope, 'week-plan'];
  const headers={'X-Class-Session-Context':context.process,'X-Class-Session-Account':context.accountId};
  const query=useQuery({queryKey:key,queryFn:async({signal})=>(await api.get<Planning>('/class-session-records/weeks/planning',{headers,signal})).data,retry:false,refetchInterval:30000});
  const [generating,setGenerating]=useState(false),[error,setError]=useState('');
  const [configurationRequired, setConfigurationRequired] = useState(false);
  const [generatedCount, setGeneratedCount] = useState<number | null>(null);
  const [advanceNotice, setAdvanceNotice] = useState('');
  async function generate() {
    setError('');
    setGeneratedCount(null);
    setGenerating(true);
    try {
      const { data } = await api.post<{ created: number; alreadyGenerated: boolean; days: unknown[] }>(
        '/class-session-records/weeks/generate', {}, { headers },
      );
      // The server returns no days when the operational period does not allow generation.
      if (!data.alreadyGenerated && data.days.length === 0) {
        setConfigurationRequired(true);
        return;
      }
      if (!data.alreadyGenerated) setGeneratedCount(data.created);
      await cache.invalidateQueries({ queryKey: scope });
    }
    catch(e){setError(apiErrorMessage(e));}finally{setGenerating(false);}
  }
  return <section aria-label="Planificación semanal de partes" className="mx-auto mt-5 w-[calc(100%-2rem)] max-w-[1232px] overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <div className="flex items-center gap-3 border-b border-line bg-marino-50 px-5 py-4"><FiCalendar className="text-xl text-guinda-700"/><div><h2 className="font-display font-bold text-marino-900">Planificación semanal</h2><p className="text-xs text-ink-500">Una jornada de la próxima semana puede dictarse el domingo previo.</p></div></div>
    <div className="space-y-4 p-5">
      <Button variant="secondary" onClick={onConfigure}>Configuración operativa</Button>
      {(error||query.error)&&<div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error||apiErrorMessage(query.error)} <Button size="sm" variant="secondary" onClick={()=>void query.refetch()}>Actualizar planificación</Button></div>}
      {query.isPending&&<p role="status">Cargando planificación…</p>}
      {generatedCount !== null && <p role="status">{generatedCount === 0
        ? 'No hay bloques programados pendientes para las fechas habilitadas de esta semana.'
        : `Partes creados: ${generatedCount}. Selecciona un salón para abrir sus jornadas.`}</p>}
      {query.data&&<><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm"><strong>Semana actual:</strong> {display(query.data.current.from)} — {display(query.data.current.to)} <span className="ml-2 rounded-full bg-marino-50 px-2 py-1 text-xs">{query.data.current.generated?'Partes generados':'Por generar'}</span></p>{!query.data.current.generated&&<Button disabled={generating} onClick={()=>void generate()}>{generating?'Generando…':'Generar semana actual'}</Button>}</div>
      {query.data.current.advancedWeekday!==null&&<p className="rounded-xl bg-amber-50 p-3 text-sm">Esta semana incluye una jornada adelantada al domingo {display(query.data.current.sunday)}. Cada parte conserva su fecha académica.</p>}
       {advanceNotice && <p role="status">{advanceNotice}</p>}
       <WeekAdvanceForm key={`${context.process}:${query.data.next.from}`} data={query.data} headers={headers} onConfigure={onConfigure} onSaved={data=>{
         setAdvanceNotice(data.created === undefined ? 'Semana generada.' : `Semana generada: ${plural(data.created, 'parte', 'partes')}.`);
         cache.setQueryData(key,data);
         void cache.invalidateQueries({queryKey:scope,predicate:q=>q.queryKey[3]!=='week-plan'&&q.queryKey[3]!=='workspace'});
       }}/>
      </>}
    </div>
    <Dialog open={configurationRequired} onClose={() => setConfigurationRequired(false)}
      title="No se generaron partes" size="sm"
      description="La generación está deshabilitada o la semana no coincide con el período operativo."
      footer={<>
        <Button variant="secondary" onClick={() => setConfigurationRequired(false)}>Volver</Button>
        <Button onClick={() => { setConfigurationRequired(false); onConfigure(); }}>Abrir configuración</Button>
      </>}>
      <p className="text-sm">Habilita la generación y guarda un rango de fechas que incluya la jornada que quieres generar. Luego vuelve a pulsar «Generar semana actual».</p>
    </Dialog>
  </section>;
}

const limaDateTime=(iso:string)=>`${display(limaDate(new Date(iso)))} ${limaTime(iso)}`;

function WeekAdvanceForm({data,headers,onSaved,onConfigure}:{data:Planning;headers:Record<string,string>;onSaved:(data:Planning)=>void;onConfigure:()=>void}) {
  const {next}=data;
  // Once the next week is generated (with or without an advanced day) the decision is final.
  const locked=next.generated;
  const [choice,setChoice]=useState(next.weekday===null?'':String(next.weekday));
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const selected=next.days.find(d=>String(d.weekday)===choice);
  const advanced=next.days.find(d=>d.weekday===next.weekday);
  const canSubmit=!locked&&next.canChoose&&Boolean(selected?.canChoose)&&!busy;
  const message=planningMessage(next);
  const starts=next.period?.startsOn, ends=next.period?.endsOn;
  const outside=starts&&ends?[1,2,3,4,5,6].filter(day=>{
    const date=plusDays(next.from,day-1);
    return date<starts.slice(0,10)||date>ends.slice(0,10);
  }):[];
  const partialPeriod=outside.length>0&&outside.length<6;
  async function save(){
    if(!selected||!canSubmit)return;
    setBusy(true);setError('');
    try{const response=await api.patch<Planning>('/class-session-records/weeks/advance',{weekStart:next.from,weekday:selected.weekday,expectedVersion:next.version},{headers});onSaved(response.data);setConfirm(false);}
    catch(e){setError(apiErrorMessage(e));}finally{setBusy(false);}
  }
  return <div className="space-y-3 border-t border-line pt-4">
    <div className="flex items-center gap-2 text-sm font-semibold text-marino-900"><FiRepeat/> Próxima semana: {display(next.from)} — {display(next.to)}</div>
    {locked && !busy
      ? <p role="status" className="rounded-xl bg-marino-50 p-3 text-sm">{advanced
        ? <>La jornada académica del <strong>{display(advanced.academicDate)}</strong> ({advanced.label}) se dicta el domingo <strong>{display(next.sunday)}</strong>. Los partes de la semana ya fueron generados y el adelanto no puede cambiarse.</>
        : <>Los partes de la próxima semana ya fueron generados sin adelanto al domingo. La planificación no puede cambiarse.</>}</p>
      : <>
         <div className="flex flex-wrap items-end gap-4"><div className="w-full max-w-sm"><Field label="Día que se adelantará al domingo">{p=><Select {...p} disabled={!next.canChoose||busy} value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Selecciona un día</option>{next.days.map(d=><option key={d.weekday} value={d.weekday} disabled={!d.canChoose}>{d.label} · {display(d.academicDate)}{d.canChoose?` · hasta ${limaDateTime(d.cutoff)}`:d.reason?` · ${DAY_REASON[d.reason]}`:''}</option>)}</Select>}</Field></div><Button disabled={!canSubmit} onClick={()=>{setError('');setConfirm(true);}}>Adelantar y generar</Button></div>
        <p className="text-sm text-ink-500">Domingo de ejecución: <strong>{display(next.sunday)}</strong>. Se conservan cursos, docentes, salones y bloques horarios del día elegido.</p>
        <p className="text-xs text-ink-500">Cada día puede elegirse hasta una hora antes de su primer bloque del domingo (hora de Lima).{selected?.canChoose?<> Límite para {selected.label.toLowerCase()}: <strong>{limaDateTime(selected.cutoff)}</strong>.</>:next.canChoose?<> Último límite disponible: {limaDateTime(next.cutoff)}.</>:null} Al confirmar, la semana se genera de inmediato y el adelanto ya no podrá cambiarse.</p>
        {message && <p className="text-sm text-ink-500">{message.text}</p>}
        {partialPeriod && ends && <p className="text-sm text-ink-500">Fuera del periodo operativo: {outside.map(day=>WEEKDAYS[day]).join(', ')}. El periodo termina el {display(ends)}.</p>}
        {(message?.configure || partialPeriod) && <Button size="sm" variant="secondary" disabled={busy} onClick={onConfigure}>Abrir configuración</Button>}
      </>}
    <Dialog open={confirm&&(busy||!locked)} onClose={()=>!busy&&setConfirm(false)} title="Confirmar adelanto y generar semana" footer={<><Button variant="secondary" disabled={busy} onClick={()=>setConfirm(false)}>Cancelar</Button><Button disabled={!canSubmit} onClick={()=>void save()}>{busy?'Generando…':'Confirmar y generar'}</Button></>}>
      {!busy&&!selected?.canChoose&&<p role="alert">Ya no se puede adelantar esta jornada. Vuelve a la planificación para revisar los días disponibles.</p>}
      {selected&&<p className="text-sm">La jornada académica del {display(selected.academicDate)} ({selected.label}) se dictará el domingo {display(next.sunday)}, con sus mismos cursos, docentes y horarios. Sus plazos de edición corresponderán al domingo y no se repetirá en la fecha original.</p>}
      <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><strong>Acción irreversible.</strong> Al confirmar se generan de inmediato los partes de la semana del {display(next.from)} al {display(next.to)} y el adelanto no podrá modificarse ni quitarse.</p>
      <div aria-busy={busy}>{busy && <Spinner className="mt-3 size-5 text-guinda-700 motion-reduce:animate-none" />}</div>
      <div role="status">{busy && <p className="mt-2 text-sm">Generando los partes de la semana (puede tardar hasta un minuto). No cierres esta ventana.</p>}</div>
      {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </Dialog>
  </div>;
}
