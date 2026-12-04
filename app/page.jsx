'use client'
import Link from '../components/TenantLink'
import {tenantPath} from '../lib/tenant-path.mjs'
import {useEffect,useMemo,useState} from 'react'
import Shell from '../components/Shell'
import {createClient} from '../lib/supabase-browser'
import {sessionModeLabel,overview,scopeText} from '../lib/admin-labels.mjs'
import Icon from '../components/Icon'
import {isLearnerAccount} from '../lib/affiliations.mjs'

export default function Page(){
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const [orgFilter,setOrgFilter]=useState('all')
 const [courseFilter,setCourseFilter]=useState('all')
 const [period,setPeriod]=useState('all')
 const [data,setData]=useState({enrollments:[],sessions:[],evaluations:[],certificates:[],courses:[],orgs:[]})

 useEffect(()=>{(async()=>{
   const s=createClient(); const {data:{user}}=await s.auth.getUser();
   if(!user){window.location.href=tenantPath('/login',window.location.pathname);return}
   const {data:members,error:memberError}=await s.from('organization_members').select('role').eq('user_id',user.id);
   const hasManagementRole=(members||[]).some(member=>!isLearnerAccount(member.role||''));
   const {data:pendingRegistration}=await s.from('organization_registration_requests').select('id').eq('user_id',user.id).eq('status','pending').limit(1).maybeSingle();
   if(pendingRegistration&&!hasManagementRole){window.location.href=tenantPath('/inscription-en-attente',window.location.pathname);return}
   if(!memberError&&(!members?.length||members.every(member=>isLearnerAccount(member.role||'')))){window.location.href=tenantPath('/learner',window.location.pathname);return}
   const [en,ss,ev,ce,co,org]=await Promise.all([
    s.from('dashboard_enrollment_metrics').select('*'),
    s.from('dashboard_session_metrics').select('*').order('start_at',{ascending:false}),
    s.from('dashboard_evaluation_metrics').select('*'),
    s.from('dashboard_certificate_metrics').select('*').order('issued_at',{ascending:false}),
    s.from('courses').select('id,title,status,visibility,owner_organization_id,updated_at').order('updated_at',{ascending:false}),
    s.from('organizations').select('id,name,kind').order('name')
   ])
   const firstError=[en,ss,ev,ce,co,org].find(x=>x.error)
   if(firstError)setError(firstError.error.message)
   setData({enrollments:en.data||[],sessions:ss.data||[],evaluations:ev.data||[],certificates:ce.data||[],courses:co.data||[],orgs:org.data||[]})
   setLoading(false)
 })()},[])

 const cutoff=useMemo(()=>{
   if(period==='all')return null
   const d=new Date(); if(period==='30')d.setDate(d.getDate()-30); else if(period==='90')d.setDate(d.getDate()-90); else d.setFullYear(d.getFullYear()-1); return d
 },[period])
 const filtered=useMemo(()=>{
   const match=(r,dateField)=>{
     if(orgFilter!=='all' && r.organization_id!==orgFilter)return false
     if(courseFilter!=='all' && r.course_id!==courseFilter)return false
     if(cutoff && r[dateField] && new Date(r[dateField])<cutoff)return false
     return true
   }
   return {
    enrollments:data.enrollments.filter(r=>r.status!=='cancelled'&&match(r,'started_at')),
    sessions:data.sessions.filter(r=>match(r,'start_at')),
    evaluations:data.evaluations.filter(r=>match(r,'attempted_at')),
    certificates:data.certificates.filter(r=>match(r,'issued_at'))
   }
 },[data,orgFilter,courseFilter,cutoff])

 const kpis=useMemo(()=>{
   const e=filtered.enrollments, s=filtered.sessions, ev=filtered.evaluations, c=filtered.certificates
   const completed=e.filter(x=>x.status==='completed').length
   const progress=e.length?Math.round(e.reduce((a,x)=>a+Number(x.progress||0),0)/e.length):0
   const attendance=s.reduce((a,x)=>a+Number(x.registered_count||0),0)
   const present=s.reduce((a,x)=>a+Number(x.present_count||0),0)
   const attendanceRate=attendance?Math.round(present/attendance*100):0
   const attempted=ev.filter(x=>x.learner_id).length
   const passed=ev.filter(x=>x.learner_id && x.passed).length
   const passRate=attempted?Math.round(passed/attempted*100):0
   return {enrollments:e.length,completed,progress,attendanceRate,passRate,certificates:c.length,sessions:s.length}
 },[filtered])

 const orgRows=useMemo(()=>{
   const map={}; filtered.enrollments.forEach(e=>{const k=e.organization_id;if(!map[k])map[k]={name:e.organization_name,inscrits:0,completed:0,progress:0};map[k].inscrits++;map[k].progress+=Number(e.progress||0);if(e.status==='completed')map[k].completed++})
   return Object.values(map).map(x=>({...x,progress:x.inscrits?Math.round(x.progress/x.inscrits):0})).sort((a,b)=>b.inscrits-a.inscrits).slice(0,8)
 },[filtered.enrollments])
 const alerts=useMemo(()=>filtered.enrollments.filter(e=>!['completed','awaiting_validation'].includes(e.status)&&Number(e.progress)<50).sort((a,b)=>Number(a.progress)-Number(b.progress)).slice(0,8),[filtered.enrollments])
 const courseRows=useMemo(()=>{
   const map={};filtered.enrollments.forEach(e=>{const k=e.course_id;if(!map[k])map[k]={id:k,title:e.course_title,inscrits:0,completed:0,progress:0};map[k].inscrits++;map[k].progress+=Number(e.progress||0);if(e.status==='completed')map[k].completed++})
   return Object.values(map).map(x=>({...x,progress:x.inscrits?Math.round(x.progress/x.inscrits):0})).sort((a,b)=>b.inscrits-a.inscrits).slice(0,8)
 },[filtered.enrollments])

 function exportCsv(){
   const rows=[['Organisation','Formation','Apprenants','Terminés','Progression moyenne']].concat(courseRows.map(x=>[orgFilter==='all'?'Toutes':(data.orgs.find(o=>o.id===orgFilter)?.name||''),x.title,x.inscrits,x.completed,`${x.progress}%`]))
   const csv=rows.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(';')).join('\n')
   const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lms-ifap-pilotage.csv';a.click();URL.revokeObjectURL(url)
 }

 const orgName=data.orgs.find(o=>o.id===orgFilter)?.name||''
 return <Shell active="dashboard"><div className="top"><div><h1>Pilotage</h1><div className="muted">{scopeText(orgName,period)}</div></div></div>
 {error&&<div className="error" role="alert">{error}</div>}
 {loading?<div className="card">Chargement du pilotage…</div>:<>
  <div className="dashboard-filters card"><label>Organisation<select value={orgFilter} onChange={e=>setOrgFilter(e.target.value)}><option value="all">Toutes les organisations</option>{data.orgs.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>Formation<select value={courseFilter} onChange={e=>setCourseFilter(e.target.value)}><option value="all">Toutes les formations</option>{data.courses.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label>Période<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">Tout l'historique</option><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="365">12 derniers mois</option></select></label></div>
  <div className="dashboard-pair">
   <section className="panel"><div className="panel-head"><h2>Vue d’ensemble</h2></div><ul className="figures">{overview({courses:data.courses,enrollments:filtered.enrollments,certificates:filtered.certificates}).map(x=><li key={x.label}><Icon name={x.icon}/><span>{x.label}</span><strong>{x.value}</strong></li>)}</ul></section>
   <section className="panel"><div className="panel-head"><h2>Actions courantes</h2></div><ul className="quick">
    <li><Link href="/courses/new"><b>Créer une formation</b><span>Fiche, contenus, publication</span></Link></li>
    <li><Link href="/courses"><b>Inscrire des apprenants</b><span>Depuis un déploiement, sur la fiche d’une formation</span></Link></li>
    <li><Link href="/sessions"><b>Planifier une session</b><span>Présentiel ou visio</span></Link></li>
    <li><button type="button" onClick={exportCsv}><b>Exporter le suivi</b><span>Fichier CSV, selon les filtres</span></button></li>
   </ul></section>
  </div>
  <div className="card dashboard-course"><div className="section-head"><div><h2>Suivi par formation</h2><p className="muted">Les huit formations qui comptent le plus d’inscriptions</p></div><Link href="/courses" className="text-link">Gérer les formations →</Link></div>{courseRows.length?<table className="table"><thead><tr><th>Formation</th><th>Inscriptions</th><th>Terminées</th><th>Taux d’achèvement</th><th>Progression moyenne</th></tr></thead><tbody>{courseRows.map(x=><tr key={x.id}><td><Link className="text-link" href={`/courses/${x.id}`}>{x.title}</Link></td><td>{x.inscrits}</td><td>{x.completed}</td><td>{Math.round(x.completed/x.inscrits*100)} %</td><td><Progress value={x.progress}/></td></tr>)}</tbody></table>:<Empty text="Aucune inscription pour ces filtres."/>}</div>
  <div className="grid2 dashboard-main"><div className="card"><div className="section-head"><div><h2>Activité par organisation</h2><p className="muted">Inscriptions et progression moyenne</p></div></div>{orgRows.length?<table className="table"><thead><tr><th>Organisation</th><th>Inscrits</th><th>Terminés</th><th>Progression</th></tr></thead><tbody>{orgRows.map(x=><tr key={x.name}><td><b>{x.name}</b></td><td>{x.inscrits}</td><td>{x.completed}</td><td><Progress value={x.progress}/></td></tr>)}</tbody></table>:<Empty text="Aucune donnée pour ces filtres."/>}</div>
   <div className="card"><h2>Indicateurs pédagogiques</h2><Metric label="Progression moyenne" value={kpis.progress}/><Metric label="Présence" value={kpis.attendanceRate}/><Metric label="Réussite évaluations" value={kpis.passRate}/><div className="mini-note">Calculés à partir des inscriptions, des présences sur {kpis.sessions} {kpis.sessions>1?'sessions':'session'} et des évaluations.</div></div></div>
  <div className="grid2"><div className="card"><div className="section-head"><div><h2>Apprenants à accompagner</h2><p className="muted">Progression inférieure à 50 % et formation non terminée.</p></div></div>{alerts.length?<table className="table"><thead><tr><th>Formation</th><th>Organisation</th><th>Progression</th></tr></thead><tbody>{alerts.map((x,i)=><tr key={x.enrollment_id||i}><td><b>{x.course_title}</b></td><td>{x.organization_name}</td><td><Progress value={Math.round(Number(x.progress||0))}/></td></tr>)}</tbody></table>:<Empty text="Aucun apprenant ne nécessite d'accompagnement prioritaire."/>}</div><div className="card"><h2>Sessions</h2><p className="muted">{kpis.sessions} {kpis.sessions>1?'sessions':'session'} dans le périmètre sélectionné</p><div className="session-strip">{filtered.sessions.slice(0,5).map(s=><div className="session-card" key={s.session_id}><b>{s.title||s.course_title}</b><span>{s.organization_name}</span><span>{s.start_at?new Date(s.start_at).toLocaleDateString('fr-FR'):''} · {sessionModeLabel(s.mode)}</span></div>)}</div></div><div className="card"><h2>Attestations récentes</h2>{filtered.certificates.slice(0,5).map(c=><div className="certificate-row" key={c.attestation_id}><div><b>{c.certificate_number||'Certificat'}</b><div className="muted small">{c.learner_id?'Apprenant':'—'} · {c.course_title}</div></div><span className="badge">{c.revoked_at?'Révoquée':'Valide'}</span></div>)}{!filtered.certificates.length&&<Empty text="Aucune attestation."/>}</div></div>
 </>}
 </Shell>
}
function Progress({value}){return <div className="progress-wrap"><div className="progress"><span style={{width:`${Math.min(100,value)}%`}}/></div><b>{value}%</b></div>}
function Metric({label,value}){return <div className="metric"><div><span>{label}</span><b>{value}%</b></div><div className="progress"><span style={{width:`${Math.min(100,value)}%`}}/></div></div>}
function Empty({text}){return <div className="empty">{text}</div>}
