'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {createClient} from '../lib/supabase-browser'
import Icon from './Icon'
import {isLearnerAccount} from '../lib/affiliations.mjs'

const nav=[
 {key:'dashboard',label:'Pilotage',href:'/',icon:'chart'},
 {key:'learner',label:'Mon espace',href:'/learner',icon:'home'},
 {key:'courses',label:'Formations',href:'/courses',icon:'book'},
 {key:'catalog',label:'Catalogue',href:'/catalog',icon:'grid'},
 {key:'learners',label:'Apprenants',href:'/learners',icon:'users'},
 {key:'registrations',label:'Demandes d’accès',href:'/inscriptions',icon:'user-check'},
 {key:'registration-settings',label:'Inscriptions en ligne',href:'/registration-settings',icon:'settings'},
 {key:'sessions',label:'Sessions',href:'/sessions',icon:'calendar'},
 {key:'certificates',label:'Attestations',href:'/certificates',icon:'award'},
]
const LEARNER=['learner','catalog','certificates']
const ROLES={learner:'Stagiaire',trainer:'Formateur',org_admin:'Administration',platform_admin:'Administration'}

export default function Shell({children,active}){
 const [email,setEmail]=useState(''),[org,setOrg]=useState(''),[role,setRole]=useState(null)
 useEffect(()=>{(async()=>{const s=createClient();const {data:{user}}=await s.auth.getUser();if(!user)return;setEmail(user.email||'');const {data,error}=await s.from('organization_members').select('role,organizations(name)').eq('user_id',user.id);if(error)return;const memberships=data||[];const preferred=memberships.find(x=>x.role==='platform_admin')||memberships.find(x=>x.role==='org_admin')||memberships.find(x=>x.role==='trainer')||memberships[0];const hasManagementRole=memberships.some(x=>x.role!=='learner');const {data:pending}=await s.from('organization_registration_requests').select('id').eq('user_id',user.id).eq('status','pending').limit(1).maybeSingle();if(pending&&!hasManagementRole){window.location.href='/inscription-en-attente';return}setOrg(preferred?.organizations?.name||'');setRole(preferred?.role||'')})()},[])
 const logout=async()=>{await createClient().auth.signOut();window.location.href='/login'}
 const learner=isLearnerAccount(role)
 const administrator=['org_admin','platform_admin'].includes(role)
 // Tant que le rôle n'est pas connu, le menu reste vide : un stagiaire ne voit pas passer le menu d'administration.
 const items=role===null?[]:nav.filter(x=>learner?LEARNER.includes(x.key):x.key!=='catalog'&&(x.key!=='registrations'||administrator)&&(x.key!=='registration-settings'||administrator))
 return <div className="shell">
  <a className="skip-link" href="#contenu">Aller au contenu</a>
  <header className="topbar">
   <Link href={learner?'/learner':'/'} className="wordmark"><b>IFAP</b><span>Formation</span></Link>
   <span className="topbar-org">{org}</span>
   <div className="topbar-user">
    <div className="topbar-id"><b>{ROLES[role]||(learner?'Stagiaire':'Mon compte')}</b><span>{email}</span></div>
    <span className="topbar-avatar" aria-hidden="true">{(email||'?').slice(0,1).toUpperCase()}</span>
    <button type="button" className="topbar-logout" onClick={logout}><Icon name="logout" size={18}/><span>Se déconnecter</span></button>
   </div>
  </header>
  <div className="shell-body">
   <nav className={learner?'rail rail-learner':'rail'} aria-label="Menu principal">
    {items.map(x=><Link key={x.key} href={x.href} className={active===x.key?'rail-link current':'rail-link'} aria-current={active===x.key?'page':undefined}><Icon name={x.icon}/><span>{x.label}</span></Link>)}
   </nav>
   <main className="page" id="contenu">{children}</main>
  </div>
 </div>
}
