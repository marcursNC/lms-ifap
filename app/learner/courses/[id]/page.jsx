'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {useParams} from 'next/navigation'
import Shell from '../../../../components/Shell'
import ScormPlayer from '../../../../components/ScormPlayer'
import {createClient} from '../../../../lib/supabase-browser'
import {ENROLLMENT_LABELS} from '../../../../lib/enrollment-rules.mjs'
import {orderedTree} from '../../../../lib/content-rules.mjs'
import {moduleState} from '../../../../lib/learner-rules.mjs'

export default function LearnerCourse(){
  const {id}=useParams()
  const [row,setRow]=useState(null),[modules,setModules]=useState([]),[resources,setResources]=useState([]),[completedResources,setCompletedResources]=useState(new Set()),[completedModules,setCompletedModules]=useState(new Set()),[loading,setLoading]=useState(true),[error,setError]=useState(''),[opened,setOpened]=useState(null),[busy,setBusy]=useState(''),[playing,setPlaying]=useState(null),[evaluations,setEvaluations]=useState([]),[passed,setPassed]=useState(new Set())

  useEffect(()=>{(async()=>{
    const s=createClient(); const {data:{user}}=await s.auth.getUser()
    if(!user){location.href='/login';return}
    const {data:l}=await s.from('learners').select('id').eq('user_id',user.id).maybeSingle()
    if(!l){setError('Profil apprenant introuvable.');setLoading(false);return}
    const {data:e,error:ee}=await s.from('enrollments').select('id,status,progress,started_at,completed_at,deployment_id,deployments(id,course_id,courses(id,title,description,duration_minutes,modality,objectives))').eq('deployment_id',id).eq('learner_id',l.id).maybeSingle()
    if(ee||!e){setError(ee?.message||'Cette formation ne vous est pas accessible.');setLoading(false);return}
    setRow(e)
    const {data:m,error:me}=await s.from('course_modules').select('id,title,description,position,is_required').eq('course_id',e.deployments.course_id).is('retired_at',null).order('position')
    if(me){setError(me.message);setLoading(false);return}
    setModules(m||[])
    const {data:rs,error:re}=await s.from('course_resources').select('id,module_id,title,resource_type,storage_path,external_url,metadata,is_required,position').eq('course_id',e.deployments.course_id).is('retired_at',null).order('position')
    if(re){setError(re.message);setLoading(false);return}
    setResources(rs||[])
    const {data:acts}=await s.from('learning_activity_log').select('resource_id,module_id,activity_type').eq('enrollment_id',e.id).in('activity_type',['resource_completed','module_completed'])
    setCompletedResources(new Set((acts||[]).filter(a=>a.activity_type==='resource_completed'&&a.resource_id).map(a=>a.resource_id)))
    setCompletedModules(new Set((acts||[]).filter(a=>a.activity_type==='module_completed'&&a.module_id).map(a=>a.module_id)))
    const {data:evs}=await s.from('evaluations').select('id,title,pass_score,is_required').eq('course_id',e.deployments.course_id).order('title')
    setEvaluations(evs||[])
    if(evs?.length){const {data:won}=await s.from('evaluation_attempts').select('evaluation_id').eq('learner_id',l.id).eq('passed',true);setPassed(new Set((won||[]).map(a=>a.evaluation_id)))}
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

  return <Shell active="learner">
    <header className="top">
      <div><Link className="back-link" href="/learner">← Mon espace</Link><div className="eyebrow">MA FORMATION</div><h1>{row?.deployments?.courses?.title||'Formation'}</h1><p className="muted">{row?.deployments?.courses?.description||'Votre parcours de développement des compétences.'}</p></div>
      <div className="course-progress-large" aria-label={`Progression : ${Math.round(Number(row?.progress||0))} pour cent`}><span aria-hidden="true">{Math.round(Number(row?.progress||0))}%</span><div className="progress" role="progressbar" aria-valuenow={Math.round(Number(row?.progress||0))} aria-valuemin="0" aria-valuemax="100" aria-label="Progression de la formation"><span aria-hidden="true" style={{width:`${Math.min(100,Number(row?.progress||0))}%`}}/></div></div>
    </header>
    {error&&<div className="error" role="alert">{error}</div>}
    {loading?<div className="card" role="status" aria-live="polite">Chargement de votre parcours…</div>:<>
      <section className="course-hero-meta" aria-label="Informations sur la formation"><span>◷ {row?.deployments?.courses?.duration_minutes?`${row.deployments.courses.duration_minutes} min`:'À votre rythme'}</span><span>▣ {row?.deployments?.courses?.modality||'E-learning'}</span><span>✓ {ENROLLMENT_LABELS[row?.status]||'En cours'}</span></section>
      {row?.status==='awaiting_validation'&&<div className="success" role="status">Parcours accompli. L’attestation sera délivrée après validation par l’organisme de formation.</div>}
      {row?.status==='pending'&&<div className="success" role="status">Votre demande d’inscription est en attente d’acceptation par votre employeur.</div>}
      {row?.status==='cancelled'&&<div className="error" role="status">Cette inscription est annulée : votre activité n’est plus enregistrée.</div>}
      <div className="grid2 learner-detail-grid">
        <section className="card" aria-labelledby="programme-title"><span className="eyebrow">PARCOURS</span><h2 id="programme-title">Votre programme</h2>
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
              {['cancelled','pending'].includes(row?.status)?null:<Link className="resource-complete" href={`/learner/evaluations/${ev.id}`}>{passed.has(ev.id)?'✓ Réussie · Repasser':'Passer'}</Link>}</div>)}
          </div>}
        </section>
        <section className="card" aria-labelledby="progress-title"><span className="eyebrow">VOTRE PROGRESSION</span><h2 id="progress-title">{Math.round(Number(row?.progress||0))}%</h2><p className="muted">Votre progression se met à jour au fil de vos activités et de vos sessions.</p><div className="big-progress" role="progressbar" aria-valuenow={Math.round(Number(row?.progress||0))} aria-valuemin="0" aria-valuemax="100" aria-label="Progression de votre formation"><span aria-hidden="true" style={{width:`${Math.min(100,Number(row?.progress||0))}%`}}/></div><Link className="btn" href="/learner">Retour à mon espace</Link></section>
      </div>
    </>}
    {playing&&<ScormPlayer resource={playing} enrollment={row} onResult={result=>scormResult(playing,result)} onClose={()=>{setPlaying(null);refreshProgress()}}/>}
  </Shell>
}