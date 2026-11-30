'use client'
import {tenantPath} from '../../../../lib/tenant-path.mjs'
import Link from '../../../../components/TenantLink'
import {useEffect,useState} from 'react'
import {useParams} from 'next/navigation'
import Shell from '../../../../components/Shell'
import ScormPlayer from '../../../../components/ScormPlayer'
import {createClient} from '../../../../lib/supabase-browser'
import {orderedTree} from '../../../../lib/content-rules.mjs'
import {cardState,moduleState,resumeTarget} from '../../../../lib/learner-rules.mjs'
import {bulletLines,formatDuration} from '../../../../lib/course-sheet.mjs'
import {CoverImage,useCoverUrls} from '../../../../components/CourseCover'
import Icon from '../../../../components/Icon'
import {pastEmployer,pickEnrollment,usablePeriods,withInscription} from '../../../../lib/affiliations.mjs'

export default function LearnerCourse(){
  const {id}=useParams()
  const [row,setRow]=useState(null),[modules,setModules]=useState([]),[resources,setResources]=useState([]),[completedResources,setCompletedResources]=useState(new Set()),[completedModules,setCompletedModules]=useState(new Set()),[loading,setLoading]=useState(true),[error,setError]=useState(''),[opened,setOpened]=useState(null),[busy,setBusy]=useState(''),[playing,setPlaying]=useState(null),[evaluations,setEvaluations]=useState([]),[passed,setPassed]=useState(new Set()),[former,setFormer]=useState('')

  useEffect(()=>{(async()=>{
    const s=createClient(); const {data:{user}}=await s.auth.getUser()
    if(!user){location.href=tenantPath('/login',window.location.pathname);return}
    const {data:periods,error:pe}=await s.rpc('my_affiliations')
    const ids=usablePeriods(periods||[]).map(p=>p.learner_id)
    if(pe||!ids.length){setError(pe?.message||'Profil apprenant introuvable.');setLoading(false);return}
    const {data:found,error:ee}=await s.from('enrollments').select('id,learner_id,status,progress,started_at,completed_at,deployment_id,deployments(id,course_id,courses(id,title,summary,description,duration_minutes,modality,objectives,target_audience,prerequisites,programme,validation_info,thumbnail_path))').eq('deployment_id',id).in('learner_id',ids)
    const e=pickEnrollment(found||[],periods,new URLSearchParams(window.location.search).get('inscription'))
    if(ee||!e){setError(ee?.message||'Cette formation ne vous est pas accessible.');setLoading(false);return}
    setRow(e);setFormer(pastEmployer(e.learner_id,periods))
    const {data:m,error:me}=await s.from('course_modules').select('id,title,description,position,is_required').eq('course_id',e.deployments.course_id).is('retired_at',null).order('position')
    if(me){setError(me.message);setLoading(false);return}
    setModules(m||[])
    const {data:rs,error:re}=await s.from('course_resources').select('id,module_id,title,resource_type,storage_path,external_url,metadata,is_required,position').eq('course_id',e.deployments.course_id).is('retired_at',null).order('position')
    if(re){setError(re.message);setLoading(false);return}
    setResources(rs||[])
    // Le premier module est déplié : le contenu à suivre est visible sans clic.
    const first=orderedTree(m||[],rs||[])[0]
    if(first)setOpened(first.id||'hors-module')
    const {data:acts}=await s.from('learning_activity_log').select('resource_id,module_id,activity_type').eq('enrollment_id',e.id).in('activity_type',['resource_completed','module_completed'])
    setCompletedResources(new Set((acts||[]).filter(a=>a.activity_type==='resource_completed'&&a.resource_id).map(a=>a.resource_id)))
    setCompletedModules(new Set((acts||[]).filter(a=>a.activity_type==='module_completed'&&a.module_id).map(a=>a.module_id)))
    const {data:evs}=await s.from('evaluations').select('id,title,pass_score,is_required').eq('course_id',e.deployments.course_id).order('title')
    setEvaluations(evs||[])
    if(evs?.length){const {data:won}=await s.from('evaluation_attempts').select('evaluation_id').eq('learner_id',e.learner_id).eq('passed',true);setPassed(new Set((won||[]).map(a=>a.evaluation_id)))}
    setLoading(false)
  })()},[id])

  // Résultat enregistré par un module : la base a déjà tracé et calculé, on relit.
  function scormResult(resource,result){
    if(result?.completed) setCompletedResources(prev=>new Set([...prev,resource.id]))
    refreshProgress()
  }

  async function openResource(resource){
    // Un module SCORM s'ouvre dans la page ; ses traces sont écrites par la base.
    if(resource.resource_type==='scorm'){
      if(!['cancelled','pending'].includes(row?.status)){setError('');setPlaying(resource)}
      return
    }
    // L'onglet s'ouvre avant tout appel asynchrone, sinon le navigateur le bloque.
    const tab=window.open('','_blank')
    if(tab) tab.opener=null
    setError('')
    const s=createClient()
    await s.from('learning_activity_log').insert({enrollment_id:row.id,resource_id:resource.id,module_id:resource.module_id,activity_type:'resource_opened',started_at:new Date().toISOString(),progress:0,metadata:{resource_type:resource.resource_type||'unknown'}})
    let url=resource.external_url?.startsWith('https://')?resource.external_url:null
    if(resource.storage_path){const {data}=await s.storage.from('course-resources').createSignedUrl(resource.storage_path,3600);url=data?.signedUrl||null}
    if(tab&&url) tab.location.replace(url)
    else{tab?.close();setError(url?'Autorisez l’ouverture d’un nouvel onglet pour ce site.':'Impossible d’ouvrir ce document.')}
  }

  // La progression est calculée par la base : on la relit.
  async function refreshProgress(){
    const {data}=await createClient().from('enrollments').select('status,progress,completed_at').eq('id',row.id).maybeSingle()
    if(data)setRow(prev=>({...prev,...data}))
  }

  async function completeResource(resource){
    setBusy(resource.id)
    const s=createClient()
    const {error:e}=await s.from('learning_activity_log').insert({enrollment_id:row.id,resource_id:resource.id,module_id:resource.module_id,activity_type:'resource_completed',started_at:new Date().toISOString(),ended_at:new Date().toISOString(),progress:100,metadata:{resource_type:resource.resource_type||'unknown'}})
    if(e)setError(e.message); else {setCompletedResources(prev=>new Set([...prev,resource.id]));await refreshProgress()}
    setBusy('')
  }

  async function completeModule(module){
    setBusy(module.id)
    const s=createClient()
    const {error:e}=await s.from('learning_activity_log').insert({enrollment_id:row.id,module_id:module.id,activity_type:'module_completed',started_at:new Date().toISOString(),ended_at:new Date().toISOString(),progress:100,metadata:{module_title:module.title}})
    if(e)setError(e.message); else {setCompletedModules(prev=>new Set([...prev,module.id]));await refreshProgress()}
    setBusy('')
  }

  const resourceTypeLabel=(type)=>({video:'Vidéo',pdf:'PDF',document:'Document',link:'Lien',scorm:'Module interactif',audio:'Audio'}[type]||type||'Ressource')

  const course=row?.deployments?.courses
  const images=useCoverUrls([course?.thumbnail_path])
  const percent=Math.round(Number(row?.progress||0))
  const closed=['cancelled','pending'].includes(row?.status)
  const target=resumeTarget(orderedTree(modules,resources).flatMap(m=>m.resources),completedResources)
  const state=row&&cardState(row,false)
  const objectives=bulletLines(course?.objectives),programme=bulletLines(course?.programme)
  const facts=[['Durée annoncée',formatDuration(course?.duration_minutes)],['Modalité',course?.modality],['Public',course?.target_audience],['Prérequis',course?.prerequisites]].filter(([,v])=>v)

  return <Shell active="learner">
    <div className="stack">
    <Link className="text-link" href="/learner">Retour à mon espace</Link>
    {error&&<div className="error" role="alert">{error}</div>}
    {loading?<div className="card" role="status" aria-live="polite">Chargement de votre parcours…</div>:row&&<>
      <header className="course-head">
        <div className="course-head-copy">
          <span className={`state ${state.tone}`}>{state.label}</span>
          <h1>{course?.title||'Formation'}</h1>
          {(course?.summary||course?.description)&&<p>{course.summary||course.description}</p>}
          {target&&!closed&&<button type="button" className="btn highlight" onClick={()=>openResource(target)}><Icon name="play" size={18}/>{state.action} la formation</button>}
        </div>
        <div className="thumb" aria-hidden="true">{images[course?.thumbnail_path]?<CoverImage url={images[course.thumbnail_path]}/>:(course?.title||'F').slice(0,1)}</div>
      </header>
      {former&&<div className="notice" role="status">Formation suivie quand vous étiez chez {former}.</div>}
      {row.status==='awaiting_validation'&&<div className="success" role="status">Parcours accompli. L’attestation sera délivrée après validation par l’organisme de formation.</div>}
      {row.status==='pending'&&<div className="success" role="status">Votre demande d’inscription est en attente d’acceptation par votre employeur.</div>}
      {row.status==='cancelled'&&<div className="error" role="status">Cette inscription est annulée : votre activité n’est plus enregistrée.</div>}
      <div className="course-columns">
        <div className="course-main">
        <section className="panel" aria-labelledby="programme-title"><div className="panel-head"><h2 id="programme-title">Contenu à suivre</h2></div><div className="module-list">
          {orderedTree(modules,resources).length?orderedTree(modules,resources).map((m,i)=>{const rs=m.resources;const {done,canValidate,blocked}=moduleState(m,{resources:completedResources,modules:completedModules,status:row?.status});const isOpen=opened===(m.id||'hors-module');return <article className="module-row" key={m.id||'hors-module'}>
            <button type="button" className="module-toggle" aria-expanded={isOpen} onClick={()=>setOpened(isOpen?null:m.id||'hors-module')}><span className="module-number" aria-hidden="true">{i+1}</span><span><b>{m.title}</b><span className="muted small">{m.description||(m.id?'Module de formation':'Documents complémentaires')}</span>{m.is_required&&<span className="badge">Obligatoire</span>}</span><span aria-hidden="true">{done?'✓':isOpen?'−':'+'}</span></button>
            {isOpen&&<div className="module-resources" aria-label={`Ressources du module ${m.title}`}>
              {rs.length?rs.map(resource=><div className="resource-row" key={resource.id}><button type="button" onClick={()=>openResource(resource)}><span className="resource-icon" aria-hidden="true">↗</span><span><b>{resource.title}</b><span className="muted small">{resourceTypeLabel(resource.resource_type)}{resource.is_required?' · Obligatoire':' · Facultatif'}</span></span></button>{resource.resource_type==='scorm'
                ?<button type="button" className="resource-complete" disabled={['cancelled','pending'].includes(row?.status)} onClick={()=>openResource(resource)}>{completedResources.has(resource.id)?'✓ Terminé · Revoir':'Lancer'}</button>
                :<button type="button" className="resource-complete" disabled={['cancelled','pending'].includes(row?.status)||completedResources.has(resource.id)||busy===resource.id} onClick={()=>completeResource(resource)}>{completedResources.has(resource.id)?'✓ Terminé':busy===resource.id?'…':'Terminer'}</button>}</div>):<p className="empty">Aucune ressource disponible pour le moment.</p>}
              {canValidate&&<button type="button" className="btn module-complete" disabled={busy===m.id} onClick={()=>completeModule(m)}>{busy===m.id?'Validation…':'Valider le module'}</button>}
              {blocked&&<p className="muted small">Le module sera terminé quand ses ressources obligatoires le seront.</p>}
              {done&&<p className="success" role="status">Module terminé ✓</p>}
            </div>}
          </article>}):<div className="empty">Les contenus seront bientôt disponibles.</div>}
          {evaluations.length>0&&<div className="module-resources" aria-label="Évaluations de la formation"><h3>Évaluations</h3>
            {evaluations.map(ev=><div className="resource-row" key={ev.id}><span><b>{ev.title}</b><span className="muted small">Seuil : {ev.pass_score}%{ev.is_required?' · Obligatoire':' · Facultative'}</span></span>
              {['cancelled','pending'].includes(row?.status)?null:<Link className="resource-complete" href={withInscription(`/learner/evaluations/${ev.id}`,row.id)}>{passed.has(ev.id)?'✓ Réussie · Repasser':'Passer'}</Link>}</div>)}
          </div>}
        </div></section>
        {objectives.length>0&&<section className="panel" aria-labelledby="objectifs-title"><div className="panel-body"><h2 id="objectifs-title">Vous saurez</h2><ul className="sheet-list">{objectives.map((o,i)=><li key={i}>{o}</li>)}</ul></div></section>}
        {programme.length>0&&<section className="panel" aria-labelledby="deroule-title"><div className="panel-body"><h2 id="deroule-title">Programme</h2><ol className="sheet-list">{programme.map((o,i)=><li key={i}>{o}</li>)}</ol></div></section>}
        {course?.summary&&course?.description&&<section className="panel" aria-labelledby="presentation-title"><div className="panel-body"><h2 id="presentation-title">Présentation</h2><p className="sheet-text">{course.description}</p></div></section>}
        </div>
        <aside className="course-side">
          {course?.validation_info&&<section className="panel panel-validation" aria-labelledby="validation-title"><div className="panel-body"><h2 id="validation-title">Pour valider</h2><p>{course.validation_info}</p></div></section>}
          <section className="panel" aria-labelledby="progress-title"><div className="panel-body"><h2 id="progress-title">Votre progression</h2><div className="course-progress"><div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100" aria-label="Progression de la formation"><span aria-hidden="true" style={{width:`${Math.min(100,percent)}%`}}/></div><b>{percent} %</b></div></div></section>
          {facts.length>0&&<section className="panel" aria-label="Informations sur la formation"><dl className="facts">{facts.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
        </aside>
      </div>
    </>}
    </div>
    {playing&&<ScormPlayer resource={playing} enrollment={row} onResult={result=>scormResult(playing,result)} onClose={()=>{setPlaying(null);refreshProgress()}}/>}
  </Shell>
}
