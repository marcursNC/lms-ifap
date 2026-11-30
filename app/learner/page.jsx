'use client'
import {tenantPath} from '../../lib/tenant-path.mjs'

import Link from '../../components/TenantLink'
import { useEffect, useMemo, useState } from 'react'
import Shell from '../../components/Shell'
import { CoverImage, useCoverUrls } from '../../components/CourseCover'
import { formatDuration } from '../../lib/course-sheet.mjs'
import { createClient } from '../../lib/supabase-browser'
import { cardState, learnerOverview } from '../../lib/learner-rules.mjs'
import Icon from '../../components/Icon'
import { currentPeriod, pastEmployer, periodText, usablePeriods, withInscription } from '../../lib/affiliations.mjs'

export default function LearnerHome() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [periods, setPeriods] = useState([])
  const [rows, setRows] = useState([])
  const [certs, setCerts] = useState([])
  const [catalog, setCatalog] = useState([])
  const [sessions, setSessions] = useState([])
  const [attendance, setAttendance] = useState([])

  useEffect(() => {
    ;(async () => {
      const s = createClient()
      const { data: { user } } = await s.auth.getUser()
      if (!user) { location.href = tenantPath('/login', window.location.pathname); return }

      const { data: p, error: pe } = await s.rpc('my_affiliations')
      const usable = usablePeriods(p || [])

      if (pe || !usable.length) {
        setError(pe?.message || (p?.length ? 'Votre fiche apprenant est suspendue. Contactez l’administrateur de votre organisation.' : 'Aucun profil apprenant associé à ce compte.'))
        setLoading(false)
        return
      }
      setPeriods(p)
      const learnerIds = usable.map(x => x.learner_id)

      const { data: e, error: ee } = await s.from('enrollments')
        .select('id,learner_id,status,progress,started_at,completed_at,deployment_id,deployments(id,course_id,status,available_from,available_until,courses(id,title,summary,description,duration_minutes,modality,thumbnail_path))')
        .in('learner_id', learnerIds).order('started_at', { ascending: false })

      const { data: cat, error: ce } = await s.from('courses')
        .select('id,title,summary,description,category,level,tags,featured,duration_minutes,modality,thumbnail_path')
        .eq('visibility', 'ifap_catalog').eq('status', 'published')
        .order('featured', { ascending: false }).order('updated_at', { ascending: false })

      const { data: a, error: ae } = await s.from('attestations')
        .select('id,enrollment_id,certificate_number,issued_at,revoked_at,enrollments!inner(learner_id)')
        .in('enrollments.learner_id', learnerIds).order('issued_at', { ascending: false })

      const enrollmentIds = (e || []).map(x => x.id)
      let upcoming = []
      if (enrollmentIds.length) {
        const { data: se, error: seErr } = await s.from('session_enrollments')
          .select('session_id,enrollment_id,sessions(id,title,start_at,end_at,mode,location,tracking_mode,join_url,recording_url,status,required_attendance_percent)')
          .in('enrollment_id', enrollmentIds)
        if (seErr) setError(seErr.message)
        const sessionIds = (se || []).map(x => x.session_id)
        if (sessionIds.length) { const { data: at } = await s.from('attendance').select('session_id,present,attendance_percent,attended_seconds,source').in('session_id', sessionIds); setAttendance(at || []) }
        upcoming = (se || [])
          .map(x => ({ ...x.sessions, enrollment_id: x.enrollment_id }))
          .filter(x => x?.start_at && new Date(x.start_at) >= new Date())
          .sort((a, b) => new Date(a.start_at) - new Date(b.start_at))
          .slice(0, 4)
      }

      if (ee || ce || ae) setError((ee || ce || ae).message)
      setRows(e || [])
      setCerts(a || [])
      setCatalog(cat || [])
      setSessions(upcoming)
      setLoading(false)
    })()
  }, [])

  const current = currentPeriod(periods)
  const profile = current || periods[0]
  const overview = useMemo(() => learnerOverview(rows), [rows])
  const mine = overview.cards
  const next = overview.next
  const attested = useMemo(() => new Set(certs.filter(c => !c.revoked_at).map(c => c.enrollment_id)), [certs])

  const sessionStatus = (session) => { const a = attendance.find(x => x.session_id === session.id); if (new Date(session.start_at) >= new Date()) return {label:'À venir',tone:'new'}; if (!a) return {label:'Présence en attente',tone:'new'}; const ok = Number(a.attendance_percent ?? (a.present ? 100 : 0)) >= Number(session.required_attendance_percent ?? 80); return {label:ok?'Présence validée':'Présence insuffisante',tone:ok?'done':'now'} }

  const recommendations = useMemo(() => {
    const enrolled = new Set(rows.map(r => r.deployments?.course_id).filter(Boolean))
    return catalog.filter(c => !enrolled.has(c.id)).slice(0, 3)
  }, [catalog, rows])

  const images = useCoverUrls([...mine.map(r => r.deployments?.courses?.thumbnail_path), ...recommendations.map(r => r.thumbnail_path)])

  if (loading) return <Shell active="learner"><div className="card" role="status">Chargement de votre espace…</div></Shell>

  const nextCourse = next?.deployments?.courses
  const nextState = next && cardState(next, false)
  const waiting = overview.active

  return (
    <Shell active="learner">
      <div className="stack">
        <div className="page-title">
          <h1>Bonjour {profile?.first_name || ''}</h1>
          <p>{!mine.length ? 'Aucune formation ne vous est encore attribuée.' : !waiting ? 'Votre parcours est à jour.' : waiting === 1 ? 'Une formation vous attend.' : `${waiting} formations vous attendent.`}</p>
        </div>

        {error && <div className="error" role="alert">{error}</div>}
        {periods.length > 0 && !current && <div className="notice" role="status">Vous n’êtes rattaché à aucun employeur pour le moment. Vos formations et vos attestations restent accessibles. Les nouvelles inscriptions reprendront dès qu’un employeur vous sera attribué.</div>}

        {next && (
          <section className="panel resume" aria-labelledby="resume-title">
            <Thumb title={nextCourse?.title} url={images[nextCourse?.thumbnail_path]} />
            <div className="resume-copy">
              <State state={nextState} />
              <h2 id="resume-title">{nextCourse?.title}</h2>
              {nextCourse?.summary && <p>{nextCourse.summary}</p>}
              <Link className="btn highlight" href={withInscription(`/learner/courses/${next.deployment_id}`, next.id)}><Icon name="play" size={18} />{nextState.action} la formation</Link>
            </div>
          </section>
        )}

        {mine.length > 0 && (
          <section className="panel" aria-labelledby="mine-title">
            <div className="panel-head"><h2 id="mine-title">Mes formations</h2></div>
            <ul className="rows">
              {mine.map(r => {
                const c = r.deployments.courses
                const state = cardState(r, attested.has(r.id))
                const former = pastEmployer(r.learner_id, periods)
                const name = former ? `${c.title}, suivie chez ${former}` : c.title
                return (
                  <li key={r.id}>
                    <Thumb title={c.title} url={images[c.thumbnail_path]} />
                    <div className="row-main"><b>{c.title}</b><span>{[c.modality, formatDuration(c.duration_minutes)].filter(Boolean).join(', ')}</span>{former && <span>Suivie chez {former}</span>}</div>
                    <State state={state} />
                    <div className="row-actions">
                      {state.attestation && <Link className="btn secondary" href="/certificates" aria-label={`Attestation : ${name}`}>Attestation</Link>}
                      <Link className="btn" href={withInscription(`/learner/courses/${r.deployment_id}`, r.id)} aria-label={`${state.action} : ${name}`}>{state.action}</Link>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {recommendations.length > 0 && (
          <section className="panel" aria-labelledby="catalog-title">
            <div className="panel-head"><h2 id="catalog-title">Proposé au catalogue IFAP</h2><Link className="text-link" href="/catalog">Voir tout le catalogue</Link></div>
            <ul className="rows">
              {recommendations.map(c => (
                <li key={c.id}>
                  <Thumb title={c.title} url={images[c.thumbnail_path]} />
                  <div className="row-main"><b>{c.title}</b><span>{[c.category, c.level, formatDuration(c.duration_minutes)].filter(Boolean).join(', ')}</span></div>
                  <div className="row-actions"><Link className="btn secondary" href={`/learner/catalog/${c.id}`} aria-label={`Voir la fiche : ${c.title}`}>Voir la fiche</Link></div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {sessions.length > 0 && (
          <section className="panel" aria-labelledby="sessions-title">
            <div className="panel-head"><h2 id="sessions-title">Mes prochaines sessions</h2></div>
            <ul className="rows">
              {sessions.map(s => (
                <li key={s.id}>
                  <div className="thumb" aria-hidden="true">{new Date(s.start_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</div>
                  <div className="row-main"><b>{s.title || 'Session de formation'}</b><span>{[new Date(s.start_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), s.mode, s.location].filter(Boolean).join(', ')}</span></div>
                  <State state={sessionStatus(s)} />
                  <div className="row-actions">{s.join_url && <a className="btn" aria-label={`Rejoindre ${s.title || 'la session'}`} href={s.join_url} target="_blank" rel="noreferrer">Rejoindre</a>}</div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {periods.length > 0 && (
          <section className="panel" aria-labelledby="employers-title">
            <div className="panel-head"><h2 id="employers-title">Mes employeurs</h2></div>
            <ul className="rows">
              {periods.map(p => (
                <li key={p.learner_id}>
                  <div className="row-main"><b>{p.organization_name}</b><span>{periodText(p)}</span></div>
                  {!p.ended_on && <span className="state now">Employeur actuel</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Shell>
  )
}

function State({ state }) {
  return <span className={`state ${state.tone}`}>{state.tone === 'done' && <Icon name="check" size={14} />}{state.label}</span>
}

// L'image est décorative : le titre est écrit à côté.
function Thumb({ title = 'Formation', url }) {
  return <div className="thumb" aria-hidden="true">{url ? <CoverImage url={url} /> : title.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()}</div>
}
