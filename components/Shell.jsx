'use client'
import Link from './TenantLink'
import {useEffect,useState} from 'react'
import {createClient} from '../lib/supabase-browser'
import Icon from './Icon'
import {isLearnerAccount} from '../lib/affiliations.mjs'
import {tenantPath,tenantSlugFromPath} from '../lib/tenant-path.mjs'

const nav=[
 {key:'dashboard',label:'Pilotage',href:'/',icon:'chart'},
 {key:'learner',label:'Mon espace',href:'/learner',icon:'home'},
 {key:'courses',label:'Formations',href:'/courses',icon:'book'},
 {key:'catalog',label:'Catalogue',href:'/catalog',icon:'grid'},
 {key:'learners',label:'Apprenants',href:'/learners',icon:'users'},
 {key:'sessions',label:'Sessions',href:'/sessions',icon:'calendar'},
 {key:'certificates',label:'Attestations',href:'/certificates',icon:'award'},
 {key:'branding',label:'Identité visuelle',href:'/settings/branding',icon:'palette'},
 {key:'organizations',label:'Employeurs',href:'/admin/organizations',icon:'building'},
 {key:'members',label:'Membres',href:'/admin/members',icon:'users'},
 {key:'registrations',label:'Demandes d’accès',href:'/inscriptions',icon:'user-check'},
 {key:'registration-settings',label:'Inscriptions en ligne',href:'/registration-settings',icon:'settings'},
]
const LEARNER=['learner','catalog','certificates']
const ROLES={learner:'Stagiaire',trainer:'Formateur',org_admin:'Administration',platform_admin:'Administration'}

export default function Shell({children,active}){
 const [email,setEmail]=useState(''),[org,setOrg]=useState(''),[role,setRole]=useState(null),[branding,setBranding]=useState(null)
 useEffect(()=>{(async()=>{
  const s=createClient();const {data:{user}}=await s.auth.getUser();if(!user)return;setEmail(user.email||'')
  const slug=tenantSlugFromPath(window.location.pathname)
  let organizationId=null
  if(slug){const {data:site}=await s.from('organization_sites').select('organization_id').eq('slug',slug).eq('is_active',true).maybeSingle();organizationId=site?.organization_id||null}
  const {data:members,error}=await s.from('organization_members').select('organization_id,role,organizations(name)').eq('user_id',user.id).eq('is_active',true)
  if(error)return
  const member=organizationId?(members||[]).find(x=>x.organization_id===organizationId):(members||[])[0]
  const platformAdmin=(members||[]).some(x=>x.role==='platform_admin')
  if(organizationId&&!member&&!platformAdmin){window.location.href=tenantPath('/login?error=not_member',window.location.pathname);return}
  const targetId=organizationId||member?.organization_id
  setRole(platformAdmin?'platform_admin':(member?.role||''))
  const {data:organization}=targetId?await s.from('organizations').select('name').eq('id',targetId).maybeSingle():{data:null}
  setOrg(organization?.name||member?.organizations?.name||'')
  if(targetId){
   const {data:brand}=await s.from('organization_branding').select('display_name,logo_path,primary_color,secondary_color').eq('organization_id',targetId).maybeSingle()
   if(brand){const logoUrl=brand.logo_path?s.storage.from('organization-branding').getPublicUrl(brand.logo_path).data.publicUrl:null;setBranding({...brand,logoUrl})}
  }
 })()},[])
 const logout=async()=>{await createClient().auth.signOut();window.location.href=tenantPath('/login',window.location.pathname)}
 const shellStyle={'--tenant-primary':branding?.primary_color||'#00747A','--tenant-secondary':branding?.secondary_color||'#00585C'}
 const learner=isLearnerAccount(role)
 // Tant que le rôle n'est pas connu, le menu reste vide : un stagiaire ne voit pas passer le menu d'administration.
 const items=role===null?[]:nav.filter(x=>learner?LEARNER.includes(x.key):x.key!=='catalog'&&(x.key!=='branding'||['org_admin','platform_admin'].includes(role))&&(x.key!=='organizations'||role==='platform_admin')&&(x.key!=='members'||['org_admin','platform_admin'].includes(role))&&(x.key!=='registrations'||['org_admin','platform_admin'].includes(role))&&(x.key!=='registration-settings'||['org_admin','platform_admin'].includes(role)))
 return <div className="shell" style={shellStyle}>
  <a className="skip-link" href="#contenu">Aller au contenu</a>
  <header className="topbar">
   <Link href={learner?'/learner':'/'} className="wordmark">{branding?.logoUrl?<img src={branding.logoUrl} alt={branding.display_name||org} style={{maxWidth:150,maxHeight:42,objectFit:'contain'}}/>:<><b>{branding?.display_name||'IFAP'}</b><span>Formation</span></>}</Link>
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
