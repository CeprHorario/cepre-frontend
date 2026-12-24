import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {api,apiErrorMessage} from '@/api/client';
import {FiArrowLeft,FiCheck} from 'react-icons/fi';
import {Button} from '@/components/ui/Button';
import {Checkbox,Field,Input,Select,Textarea} from '@/components/ui/Field';
import {Dialog} from '@/components/ui/Overlay';
import {cn} from '@/lib/cn';
import {useDebounced} from '@/lib/useDebounced';
import {availabilityNote,limaDate,limaTime} from '@/features/partes/model';
import {useOperations,type Page,type RequestPerson,type RequestRow,type WorkBlock} from './useOperations';
import {requestPdf,RequestPdfViewer} from './RequestPdfViewer';
import {toast} from 'react-toastify';
import {checkedCandidate,coverageScopeLabel,isCoverageLocked,isFinished,offeredShift,REQUEST_REASON_MAX,REQUEST_REASON_MIN,requestDateError,selectedHours,submittedMessage} from './requestForm';

export interface PendingDocument {operationId:string;date:string;classId:string;classroom:string;hours:number[];replacementUserId:string;kind:string;mode:string;fullCoverage?:boolean}
const STEPS=['Fecha y bloques','Reemplazante','Motivo y anexos'];

export function ReplacementRequestForm({existing,coverage,onClose,onSaved}:{existing:RequestRow|null;coverage?:PendingDocument|null;onClose:()=>void;onSaved:()=>void}){
  const op=useOperations(),profile=op.context?.profile;
  const [date,setDate]=useState(existing?.date.slice(0,10)??coverage?.date.slice(0,10)??limaDate());
  const [classId,setClassId]=useState(existing?.blocks[0]?.classId??coverage?.classId??profile?.classId??'');
  const [full,setFull]=useState(!existing),[partial,setPartial]=useState<number[]>(existing?.blocks.map(b=>b.hourSessionId)??coverage?.hours??[]);
  const [shift,setShift]=useState(existing?.blocks[0]?.shiftId),[filterShift,setFilterShift]=useState('');
  const [sameTurn,setSameTurn]=useState(!!existing?.same_turn_reason),[exception,setException]=useState(existing?.same_turn_reason??'');
  const [candidate,setCandidate]=useState(existing?.replacement_user_id??coverage?.replacementUserId??''),[search,setSearch]=useState(''),[page,setPage]=useState(1);
  const [reason,setReason]=useState(existing?.reason??''),[address,setAddress]=useState(existing?.summary?.address??''),[district,setDistrict]=useState(existing?.summary?.district??''),[cui,setCui]=useState(existing?.summary?.cui??'');
  const [annexDescriptions,setAnnexDescriptions]=useState<string[]>([]);
  const attachmentInput=useRef<HTMLInputElement>(null);
  const [files,setFiles]=useState<File[]>([]),[compress,setCompress]=useState(true),[busy,setBusy]=useState(false),[failure,setFailure]=useState<{message:string;signature:string}|null>(null);
  const [step,setStep]=useState(0),[tried,setTried]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null),content=useRef<HTMLDivElement>(null);
  const [now,setNow]=useState(()=>Date.now()),[dropped,setDropped]=useState(false);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30_000);return()=>clearInterval(timer);},[]);
  const [pdf,setPdf]=useState<Blob|null>(null),[reviewed,setReviewed]=useState(''),[operationId]=useState(()=>crypto.randomUUID());
  const role=op.context?.role,staff=role==='supervisor',monitor=role==='monitor',kind=coverage?.mode==='EMERGENCY'?'EMERGENCY':existing?.kind??'NORMAL';
  const coverageOperationId=coverage?.operationId??existing?.coverage_operation_id??undefined;
  // A part coverage document (or its correction) keeps the part's date, class, blocks and replacement.
  const locked=isCoverageLocked(coverage,existing),lockedHours=locked?(coverage?.hours??existing?.blocks.map(b=>b.hourSessionId)??[]):null;
  const dateError=requestDateError(date,limaDate(),locked);
  const classes=useQuery({queryKey:[...op.scope,'request-classes'],queryFn:({signal})=>op.read<Page<{id:string;name:string}>>('classes',{page:1,limit:100},signal),enabled:!!op.context&&!staff&&!monitor&&!locked});
  useEffect(()=>{if(!classId&&classes.data?.data.length)setClassId(classes.data.data[0].id);},[classId,classes.data]);
  const work={date,kind,classId:staff?undefined:classId||undefined,coverageOperationId};
  const options=useQuery({queryKey:[...op.scope,'options',work],queryFn:({signal})=>op.read<{blocks:WorkBlock[]}>('options',work,signal),enabled:!!op.context&&!dateError&&(monitor||staff||!!classId)});
  const shifts=[...new Set(options.data?.blocks.map(b=>b.shiftId).filter((id):id is number=>id!==undefined)??[])];
  const selectedShift=offeredShift(shifts,shift),blocks=options.data?.blocks.filter(b=>!staff||b.shiftId===selectedShift)??[];
  const hours=selectedHours({blocks,full,partial,locked:lockedHours,now});
  const open=locked?blocks:blocks.filter(b=>!isFinished(b,now)),finished=locked?[]:blocks.filter(b=>isFinished(b,now));
  const fullLabel=finished.length?'Todos los bloques restantes':'Todo el turno';
  const ownShift=blocks[0]?.shiftId??profile?.shiftId;
  useEffect(()=>{if(monitor&&!sameTurn&&filterShift&&Number(filterShift)===ownShift)setFilterShift('');},[monitor,sameTurn,filterShift,ownShift]);
  const deferred=useDebounced(search);
  const eligibility={...work,hours:hours.join(','),sameTurn:sameTurn?'true':undefined};
  const browse={...eligibility,candidateShiftId:filterShift?Number(filterShift):undefined,search:deferred||undefined,page};
  const exact={...eligibility,candidateId:candidate};
  const canCheck=!!op.context&&!dateError&&options.isSuccess&&hours.length>0;
  const candidates=useQuery({queryKey:[...op.scope,'candidates',browse],queryFn:({signal})=>op.read<Page<RequestPerson>>('candidates',browse,signal),enabled:canCheck&&!locked});
  const eligibilityCheck=useQuery({queryKey:[...op.scope,'eligible-candidate',exact],queryFn:({signal})=>op.read<Page<RequestPerson>>('candidates',exact,signal),enabled:canCheck&&!!candidate,staleTime:0});
  const picked=canCheck?checkedCandidate(candidate,eligibilityCheck):undefined,first=open[0],last=open.at(-1);
  const listed=candidates.data?.data??[];
  const candidateMissingFromList=!!candidate&&!listed.some(p=>p.id===candidate);
  useEffect(()=>{if(!locked&&picked===null){setCandidate('');setDropped(true);}},[locked,picked]);
  const payload={...work,hourSessionIds:hours,replacementUserId:candidate,reason,compress,operationId,sameTurn,sameTurnReason:sameTurn?exception:undefined,address,district,cui,revisesId:existing?.id,annexDescriptions};
  const signature=JSON.stringify([payload,files.map(f=>[f.name,f.size,f.lastModified])]);
  useEffect(() => { setFailure(previous => previous?.signature === signature ? previous : null); }, [signature]);
  const error=failure&&failure.signature===signature?failure.message:'';
  const fail=(message:string)=>setFailure({message,signature});
  const checking=!!candidate&&canCheck&&picked===undefined&&!eligibilityCheck.isError;
  // Lo que falta en cada paso, en el mismo orden que STEPS.
  const issues=[
    [!!dateError,hours.length===0],
    [!candidate||(canCheck&&!picked&&!checking),sameTurn&&exception.trim().length<10],
    [address.trim().length<3,district.trim().length<3,reason.trim().length<REQUEST_REASON_MIN,files.length===0,...files.map((_,i)=>(annexDescriptions[i]?.trim().length??0)<3)],
  ].map(step=>step.some(Boolean));
  const valid=!!picked&&!issues.includes(true)&&files.length<=5;
  // Los avisos de un campo aparecen al intentar continuar, no mientras aún se está llenando.
  const show=(missing:boolean,message:string)=>tried&&missing?message:undefined;
  function goTo(next:number){setTried(false);setStep(next);requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});content.current?.scrollIntoView({block:'start'});});}
  function markMissing(at:number){setStep(at);setTried(true);requestAnimationFrame(()=>content.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());}
  const next=()=>issues[step]?markMissing(step):goTo(step+1);
  const changed=()=>{setPage(1);setReviewed('');setFailure(null);};
  const form=()=>{const data=new FormData();data.append('data',JSON.stringify(payload));files.forEach(f=>data.append('evidence',f));return data;};
  async function preview(){if(issues.includes(true)){markMissing(issues.indexOf(true));return;}if(!valid)return;setBusy(true);setFailure(null);try{setPdf(await requestPdf('/operations/requests/preview',op.headers,form()));setReviewed(signature);}catch(e){fail(apiErrorMessage(e));}finally{setBusy(false);}}
  async function submit(){if(!valid||reviewed!==signature)return;setBusy(true);setFailure(null);try{const {data}=await api.post<RequestRow>('/operations/requests',form(),{headers:{...op.headers,'Content-Type':'multipart/form-data'}});toast.success(submittedMessage(data,!!existing),{role:'status'});onSaved();}catch(e){fail(apiErrorMessage(e));}finally{setBusy(false);}}
  function addFiles(incoming:File[]){const next=[...files,...incoming];if(next.length>5){fail('Adjunta como máximo cinco anexos.');return;}if(next.some(f=>f.size>8*1024*1024||!['application/pdf','image/png','image/jpeg'].includes(f.type))){fail('Cada anexo debe ser PDF, JPG o PNG de hasta 8 MB.');return;}setFiles(next);setAnnexDescriptions([...annexDescriptions,...incoming.map(()=>'')]);setFailure(null);}
  return <><Dialog open onClose={()=>!busy&&onClose()} title={existing?'Corregir solicitud':'Solicitud de reemplazo'} size="lg" footer={<>
    <Button variant="secondary" className="mr-auto" disabled={busy} icon={step>0?<FiArrowLeft aria-hidden="true"/>:undefined} onClick={()=>step>0?goTo(step-1):onClose()}>{step>0?'Atrás':'Cancelar'}</Button>
    {step<2?<Button loading={step===0?options.isLoading:checking} onClick={next}>Continuar</Button>:<>
      <Button variant={reviewed===signature?'secondary':'primary'} loading={busy&&reviewed!==signature} disabled={busy||checking} onClick={()=>void preview()}>Previsualizar documento</Button>
      {reviewed===signature&&<Button loading={busy} disabled={!valid} onClick={()=>void submit()}>{existing?'Reenviar corrección':'Enviar solicitud'}</Button>}
    </>}
  </>}><div ref={content} className="scroll-mt-5 space-y-5" onPaste={event=>{
    if(step!==2)return;
    const images=Array.from(event.clipboardData.items).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((file):file is File=>!!file);
    if(!images.length)return;
    event.preventDefault();if(busy)return;
    addFiles(images.map((file,index)=>new File([file],`Portapapeles-${Date.now()}-${index+1}.${file.type==='image/jpeg'?'jpg':'png'}`,{type:file.type})));
  }}>
    <ol className="flex items-center gap-3" aria-label="Pasos de la solicitud">{STEPS.map((label,i)=><li key={label} aria-current={i===step?'step':undefined} className={cn('flex items-center gap-3',i<STEPS.length-1&&'flex-1')}>
      <button type="button" disabled={i>=step||busy} onClick={()=>goTo(i)} className={cn('flex items-center gap-2 text-left text-[13px] font-semibold enabled:cursor-pointer enabled:hover:underline',i===step?'text-marino-900':'text-ink-500')}>
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold',i<step?'border-ok-600 bg-ok-600 text-white':i===step?'border-guinda-700 bg-guinda-700 text-white':'border-line text-ink-500')}>{i<step?<FiCheck aria-hidden="true"/>:i+1}</span>
        <span className={i===step?undefined:'sr-only sm:not-sr-only'}>{label}</span>
      </button>
      {i<STEPS.length-1&&<span className={cn('h-0.5 min-w-4 flex-1',i<step?'bg-ok-600':'bg-line')} aria-hidden="true"/>}
    </li>)}</ol>
    <header><h3 ref={heading} tabIndex={-1} className="text-lg font-bold text-marino-900 outline-none">{STEPS[step]}</h3><p className="mt-1 text-sm text-ink-500">{[
      locked?'Estos datos vienen del parte y no se pueden cambiar. Revísalos y continúa.':'Elige el día y los bloques que necesitas que cubran.',
      locked?'Esta es la persona que cubrió tus bloques según el parte.':monitor?'Elige quién te cubrirá. Puede ser un monitor de cualquier área que esté en otro turno.':staff?'Elige al supervisor que te cubrirá.':'Elige a un docente de tu mismo curso que esté libre en esas horas. Primero aparecen quienes registraron su disponibilidad; confirma con la persona antes de enviar.',
      'Explica el motivo y adjunta tu sustento. Luego revisa el documento y envíalo.',
    ][step]}</p></header>
    {step===0&&<>
    <section className="rounded-xl border border-line bg-marino-50 p-4"><h4 className="text-[13px] font-semibold text-ink-500">Tus datos</h4><p className="mt-1 font-bold">{profile?.name??op.context?.name}</p><p className="text-sm">DNI {profile?.dni??'Pendiente de registrar'} · {profile?.email}</p><dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-ink-500">{monitor?'Salón':staff?'Código de supervisor':'Curso'}</dt><dd className="font-semibold">{monitor?profile?.classroom:staff?profile?.code:profile?.course}</dd></div><div><dt className="text-ink-500">{monitor?'Supervisor':'Turno'}</dt><dd>{monitor?profile?.supervisor:profile?.shift??'Según la clase'}</dd></div>{monitor&&<div><dt className="text-ink-500">Área / turno</dt><dd>{profile?.area} · {profile?.shift}</dd></div>}</dl></section>
    {locked&&<p className="rounded-xl bg-amber-50 p-4 text-sm">{coverage?'Documento posterior de una cobertura ya registrada.':'Esta solicitud es el documento de una cobertura registrada en el parte; la corrección la mantiene.'} La fecha, el salón, los bloques y el reemplazante se toman del parte y no se pueden cambiar; no se modifica su ejecución.</p>}
    {existing&&<p className="rounded-xl bg-amber-50 p-4 text-sm">Corrección solicitada: {existing.decision_reason}. Adjunta los anexos de esta versión; la anterior se conserva.</p>}
    <section className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Fecha del reemplazo" required error={dateError}>{p=><Input {...p} type="date" disabled={locked} value={date} min={locked?undefined:limaDate()} onChange={e=>{setDate(e.target.value);changed();}}/>}</Field>{!monitor&&!staff&&!locked&&<Field label="Clase que cubrirá el reemplazo">{p=><Select {...p} value={classId} onChange={e=>{setClassId(e.target.value);changed();}}><option value="">Selecciona una clase de tu horario</option>{classes.data?.data.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>}{staff&&shifts.length>1&&<Field label="Turno a cubrir">{p=><Select {...p} value={selectedShift} disabled={locked} onChange={e=>{setShift(Number(e.target.value));changed();}}>{shifts.map(id=><option key={id} value={id}>{op.context?.shifts?.find(s=>s.id===id)?.name??`Turno ${id}`}</option>)}</Select>}</Field>}</div>
      {locked?<div className="rounded-xl border border-line bg-marino-50 p-4 text-sm"><strong>{coverageScopeLabel(coverage?coverage.fullCoverage:existing?.summary?.full)}</strong>{blocks.filter(b=>lockedHours?.includes(b.hourSessionId)).map(b=><p key={b.hourSessionId}>{b.period?`${b.period}º bloque · `:''}{limaTime(b.start)}–{limaTime(b.end)}</p>)}<p className="mt-1 text-ink-500">{first?.className}{first?.course?` · ${first.course}`:''}</p></div>:<>
      <Field label="Cobertura solicitada">{p=><Select {...p} value={full?'FULL':'PARTIAL'} onChange={e=>{setFull(e.target.value==='FULL');changed();}}><option value="FULL">{fullLabel}</option><option value="PARTIAL">Solo algunos bloques</option></Select>}</Field>
      {full?<div className="rounded-xl border border-line bg-marino-50 p-4 text-sm">{open.length?<><strong>{fullLabel} · {first?limaTime(first.start):'—'}–{last?limaTime(last.end):'—'}</strong><p>{first?.className} · {staff?'Supervisión':profile?.course??profile?.area}</p></>:<strong>{blocks.length?'Todos los bloques de esta fecha ya terminaron. Elige otra fecha.':'Sin bloques para esta fecha.'}</strong>}{finished.length>0&&open.length>0&&<p className="mt-1 text-ink-500">No incluye los bloques terminados: {finished.map(b=>`${limaTime(b.start)}–${limaTime(b.end)}`).join(', ')}.</p>}</div>:<fieldset className="rounded-xl border border-line p-4"><legend className="px-1 text-[13px] font-semibold text-ink-700">Bloques que se cubrirán</legend>{blocks.map(b=>{const done=isFinished(b,now);return <label className={`flex gap-3 border-b py-3 text-sm${done?' text-ink-500':''}`} key={b.hourSessionId}><input type="checkbox" disabled={done} checked={hours.includes(b.hourSessionId)} onChange={e=>{setPartial(e.target.checked?[...partial.filter(id=>id!==b.hourSessionId),b.hourSessionId]:partial.filter(id=>id!==b.hourSessionId));changed();}}/>{b.course} · {limaTime(b.start)}–{limaTime(b.end)}{done&&' · Terminado'}</label>;})}</fieldset>}
      {tried&&hours.length===0&&open.length>0&&<p role="alert" className="text-sm font-medium text-danger-700">Marca al menos un bloque para continuar.</p>}
      </>}
      {options.error&&<p role="alert" className="text-red-700">{apiErrorMessage(options.error)}</p>}
    </section>
    </>}
    {step===1&&<section className="space-y-4">
      {!locked&&<><div className="grid gap-4 sm:grid-cols-2"><Field label="Buscar reemplazante">{p=><Input {...p} placeholder={monitor?'Ej.: S-101 o un correo':'Nombre o correo'} value={search} onChange={e=>{setSearch(e.target.value);setPage(1);setFailure(null);}}/>}</Field><Field label="Turno del reemplazante">{p=><Select {...p} value={filterShift} onChange={e=>{setFilterShift(e.target.value);setPage(1);setFailure(null);}}><option value="">Todos los turnos</option>{op.context?.shifts?.map(s=><option key={s.id} value={s.id} disabled={monitor&&!sameTurn&&s.id===ownShift}>{s.name}{monitor&&!sameTurn&&s.id===ownShift?' · requiere excepción':''}</option>)}</Select>}</Field></div>
      {(monitor||staff)&&<div className="space-y-3 rounded-xl border border-line p-4"><Checkbox checked={sameTurn} onChange={e=>{setSameTurn(e.target.checked);changed();}} label="Necesito a alguien de mi mismo turno" description="Es una excepción: úsala solo si no encontraste a nadie de otro turno."/>{sameTurn&&<Field label="¿Por qué necesitas la excepción?" required hint="Al menos 10 caracteres." error={show(exception.trim().length<10,'Explica el motivo con al menos 10 caracteres.')}>{p=><Textarea {...p} value={exception} maxLength={2000} onChange={e=>setException(e.target.value)}/>}</Field>}</div>}</>}
      {candidates.isFetching&&<p role="status" className="text-sm text-ink-500">Buscando reemplazantes…</p>}
      {!candidates.isFetching&&!candidates.error&&hours.length>0&&candidates.data?.total===0&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">No encontramos a nadie con esa búsqueda. Prueba con otro nombre o con «Todos los turnos».</p>}
      <Field label="Reemplazante propuesto" required error={show(!candidate,'Elige a la persona que te cubrirá.')}>{p=><Select {...p} disabled={locked} value={candidate} onChange={e=>{setCandidate(e.target.value);setDropped(false);}}><option value="">Selecciona reemplazante</option>{candidateMissingFromList&&<option value={candidate}>{picked?`${picked.name} · ${picked.shift??picked.email}`:existing?.summary?.replacement?.name??'Reemplazante seleccionado'}</option>}{listed.map(c=><option key={c.id} value={c.id}>{c.classroom?`${c.classroom} · `:c.course?`${c.course} · `:c.code?`${c.code} · `:''}{c.name} · {c.shift??c.email}{availabilityNote(c.availability)&&` · ${availabilityNote(c.availability)}`}</option>)}</Select>}</Field>
      {dropped&&!candidate&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">La persona que elegiste ya no está disponible para esa fecha, esos bloques o ese turno. Elige a otra.</p>}
      {locked&&picked===null&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">La persona registrada en el parte ya no está disponible para esta cobertura. Consulta con tu supervisor.</p>}
      {checking&&<p role="status" className="text-sm text-ink-500">Comprobando que esté disponible…</p>}
      {eligibilityCheck.isError&&canCheck&&<p role="alert" className="text-red-700">{apiErrorMessage(eligibilityCheck.error)} <Button size="sm" variant="ghost" onClick={()=>void eligibilityCheck.refetch()}>Reintentar verificación</Button></p>}
      {picked&&<div className="rounded-xl border border-line p-4 text-sm"><strong>{picked.name}</strong><p>DNI {picked.dni??'No registrado'} · {picked.email}</p>{picked.classroom&&<p>Salón: {picked.classroom} · {picked.shift}</p>}{picked.supervisor&&<p>Supervisor: {picked.supervisor}</p>}</div>}
      {!locked&&(page>1||(candidates.data?.total??0)>20)&&<div className="flex justify-end gap-2"><Button variant="ghost" disabled={page===1} onClick={()=>setPage(page-1)}>Candidatos anteriores</Button><Button variant="ghost" disabled={page*20>=(candidates.data?.total??0)} onClick={()=>setPage(page+1)}>Más candidatos</Button></div>}{candidates.error&&<p role="alert" className="text-red-700">{apiErrorMessage(candidates.error)}</p>}
    </section>}
    {step===2&&<section className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Domicilio" required error={show(address.trim().length<3,'Escribe tu domicilio.')}>{p=><Input {...p} maxLength={250} value={address} onChange={e=>setAddress(e.target.value)}/>}</Field><Field label="Distrito" required error={show(district.trim().length<3,'Escribe tu distrito.')}>{p=><Input {...p} maxLength={100} value={district} onChange={e=>setDistrict(e.target.value)}/>}</Field>{(monitor||staff)&&<Field label="CUI (si corresponde)" optional>{p=><Input {...p} maxLength={30} value={cui} onChange={e=>setCui(e.target.value)}/>}</Field>}</div>
      <Field label="Motivo documentado" required hint={`Al menos ${REQUEST_REASON_MIN} caracteres.`} error={show(reason.trim().length<REQUEST_REASON_MIN,`Explica el motivo con al menos ${REQUEST_REASON_MIN} caracteres.`)}>{p=><Textarea {...p} rows={4} maxLength={REQUEST_REASON_MAX} placeholder="Cuenta qué ocurrió y por qué necesitas el reemplazo" value={reason} onChange={e=>setReason(e.target.value)}/>}</Field>
      <div className="rounded-xl border-2 border-dashed border-line bg-marino-50 p-5 text-center text-sm"><Button variant="secondary" disabled={busy} onClick={()=>attachmentInput.current?.click()}>Agregar anexos</Button><span className="mt-2 block text-ink-500">PDF, JPG o PNG, hasta 5 archivos. También puedes pegar una imagen con Ctrl+V.</span>{tried&&files.length===0&&<span role="alert" className="mt-2 block font-medium text-danger-700">Adjunta al menos un documento de sustento.</span>}<input ref={attachmentInput} hidden aria-label="Archivos anexos" type="file" multiple accept="application/pdf,image/jpeg,image/png" onChange={e=>{addFiles(Array.from(e.target.files??[]));e.target.value='';}}/></div>
      <ul className="space-y-3">{files.map((f,i)=><li className="space-y-3 rounded-lg border border-line p-4 text-sm" key={`${f.name}:${i}`}><div className="flex items-center justify-between gap-3"><span>Anexo {i+1} · {f.name} · {(f.size/1024).toFixed(0)} KB</span><Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setFiles(files.filter((_,index)=>index!==i));setAnnexDescriptions(annexDescriptions.filter((_,index)=>index!==i));}}>Quitar anexo {i+1}</Button></div><Field label={`Descripción del anexo ${i+1}`} required error={show((annexDescriptions[i]?.trim().length??0)<3,'Indica qué documento es.')}>{p=><Input {...p} aria-describedby={p.describedBy} required maxLength={160} placeholder="Ej.: Certificado médico, copia de DNI o constancia" value={annexDescriptions[i]??''} onChange={e=>setAnnexDescriptions(annexDescriptions.map((value,index)=>index===i?e.target.value:value))}/>}</Field></li>)}</ul>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={compress} onChange={e=>setCompress(e.target.checked)}/>Optimizar imágenes para reducir el PDF</label>
      <p role="status" className="rounded-xl border border-line bg-marino-50 p-4 text-sm">{reviewed===signature?'Ya revisaste el documento. Puedes enviar la solicitud.':'La carta se dirige al Dr. Arnaldo Valdivia Loaiza y deja espacio para tu firma. Previsualízala para poder enviarla; el documento final admite hasta 2 MB.'}</p>
    </section>}
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
  </div></Dialog><RequestPdfViewer blob={pdf} onClose={()=>setPdf(null)} title="Vista previa de la solicitud"/></>;
}
