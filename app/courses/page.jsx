'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import Shell from '../../components/Shell'
import {createClient} from '../../lib/supabase-browser'
import {courseStatus,excerpt} from '../../lib/admin-labels.mjs'

export default function Courses(){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
 useEffect(()=>{(async()=>{
  const s=createClient();const {data:{user}}=await s.auth.getUser();if(!user){location.href='/login';return}
  const {data,error}=await s.from('courses').select('id,title,summary,description,visibility,status,updated_at,organizations(name)').order('updated_at',{ascending:false})
  if(error)setError(error.message);else setRows(data||[])
  setLoading(false)
 })()},[])
 return <Shell active="courses">
  <div className="top"><div><h1>Formations</h1><div className="muted">Catalogue IFAP et formations privées des organisations</div></div><div className="actions"><Link className="btn" href="/courses/new">+ Nouvelle formation</Link></div></div>
  {error&&<div className="error" role="alert">{error}</div>}
  <div className="card flush">{loading?<div className="empty">Chargement…</div>:rows.length===0?<div className="empty">Aucune formation accessible.</div>:
   <table className="table"><thead><tr><th>Formation</th><th>Propriétaire</th><th>Visibilité</th><th>État</th><th>Mise à jour</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{rows.map(r=>{const state=courseStatus(r.status);return <tr key={r.id}>
     <td className="cell-main"><Link href={`/courses/${r.id}`}><b>{r.title}</b></Link><div className="muted small">{excerpt(r)}</div></td>
     <td>{r.organizations?.name||'—'}</td>
     <td className="nowrap">{r.visibility==='ifap_catalog'?'Catalogue IFAP':'Privée'}</td>
     <td><span className={`state ${state.tone}`}>{state.label}</span></td>
     <td className="nowrap">{new Date(r.updated_at).toLocaleDateString('fr-FR')}</td>
     <td><Link className="btn secondary small-btn" href={`/courses/${r.id}`}>Ouvrir</Link></td>
    </tr>})}</tbody></table>}
  </div>
 </Shell>
}
