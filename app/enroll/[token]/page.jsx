'use client'
import {tenantPath} from '../../../lib/tenant-path.mjs'
import {useEffect,useState} from 'react'
import {useParams,useRouter} from 'next/navigation'
import Shell from '../../../components/Shell'
import {createClient} from '../../../lib/supabase-browser'
import {enrollLinkMessage,enrollLinkSuccess} from '../../../lib/enroll-link.mjs'
export default function EnrollLink(){const {token}=useParams();const router=useRouter();const [busy,setBusy]=useState(true),[error,setError]=useState(''),[ok,setOk]=useState(null);useEffect(()=>{(async()=>{const s=createClient();const {data:{user}}=await s.auth.getUser();if(!user){router.push(tenantPath(`/login?next=/enroll/${token}`, window.location.pathname));return}const {data,error}=await s.rpc('enroll_with_link',{p_token:token});if(error)setError(enrollLinkMessage(error));else setOk(enrollLinkSuccess(data));setBusy(false)})()},[token]);return <Shell active="catalog"><div className="card" style={{maxWidth:620,margin:'80px auto',textAlign:'center'}}>{busy?<><div className="eyebrow">INSCRIPTION</div><h1>Vérification du lien…</h1></>:ok?<><div className="enrolled-state">✓</div><h1>{ok.title}</h1><p>{ok.text}</p><button className="btn" onClick={()=>router.push(tenantPath('/learner', window.location.pathname))}>Accéder à mon espace →</button></>:<><div className="eyebrow">INSCRIPTION</div><h1>Lien indisponible</h1><p className="error">{error}</p><button className="btn secondary" onClick={()=>router.push(tenantPath('/learner', window.location.pathname))}>Retour à mon espace</button></>}</div></Shell>}
