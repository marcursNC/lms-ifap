'use client'
import {tenantPath} from '../../lib/tenant-path.mjs'
import Link from '../../components/TenantLink'
import {useEffect,useState} from 'react'
import Shell from '../../components/Shell'
import {createClient} from '../../lib/supabase-browser'
import {courseStatus,stateFilters,byState} from '../../lib/admin-labels.mjs'

export default function Courses(){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[state,setState]=useState('all')
 useEffect(()=>{(async()=>{
  const s=createClient();const {data:{user}}=await s.auth.getUser();if(!user){location.href=tenantPath('/login',window.location.pathname);return}
  const {data,error}=await s.from('courses').select('id,title,visibility,status,updated_at,organizations(name)').order('updated_at',{ascending:false})
  if(error)setError(error.message);else setRows(data||[])
  setLoading(false)
 })()},[])
 return <Shell active="courses">
  <div className="top"><div><h1>Formations</h1><div className="muted">Catalogue IFAP et formations réservées aux organisations</div></div><div className="actions"><Link className="btn" href="/courses/new">+ Créer une formation</Link></div></div>
  {error&&<div className="error" role="alert">{error}</div>}
  {rows.length>0&&<div className="chip-row" role="group" aria-label="Filtrer par état">{stateFilters(rows).map(x=><button key={x.key} type="button" className={state===x.key?'chip active':'chip'} aria-pressed={state===x.key} onClick={()=>setState(x.key)}>{x.label} ({x.count})</button>)}</div>}
  <div className="card flush">{loading?<div className="empty">Chargement…</div>:rows.length===0?<div className="empty">Aucune formation accessible.</div>:byState(rows,state).length===0?<div className="empty">Aucune formation dans cet état.</div>:
   <table className="table"><thead><tr><th>Formation</th><th>État</th><th>Diffusion</th><th>Modifiée le</th></tr></thead>
    <tbody>{byState(rows,state).map(r=>{const status=courseStatus(r.status);return <tr key={r.id}>
     <td className="cell-main"><Link href={`/courses/${r.id}`}><b>{r.title}</b></Link><div className="muted small">{r.organizations?.name||'—'}</div></td>
     <td><span className={`state ${status.tone}`}>{status.label}</span></td>
     <td className="nowrap">{r.visibility==='ifap_catalog'?'Catalogue IFAP':'Réservée'}</td>
     <td className="nowrap">{new Date(r.updated_at).toLocaleDateString('fr-FR')}</td>
    </tr>})}</tbody></table>}
  </div>
 </Shell>
}
