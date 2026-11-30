'use client'
import {tenantPath} from '../../../../lib/tenant-path.mjs'

import Link from '../../../../components/TenantLink'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Shell from '../../../../components/Shell'
import { createClient } from '../../../../lib/supabase-browser'
import { initials } from '../../../../components/CourseCard'
import { CoverImage, useCoverUrls } from '../../../../components/CourseCover'
import { bulletLines, formatDuration } from '../../../../lib/course-sheet.mjs'
import { currentPeriod, pastEmployer, pickEnrollment, usablePeriods, withInscription } from '../../../../lib/affiliations.mjs'

export default function CatalogDetail() {
  const { id } = useParams()
  const [course, setCourse] = useState(null)
  const [deployment, setDeployment] = useState(null)
  const [modules, setModules] = useState([])
  const [enrollment, setEnrollment] = useState(null)
  const [learner, setLearner] = useState(null)
  const [former, setFormer] = useState(null)
  const [departed, setDeparted] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const image = useCoverUrls([course?.thumbnail_path])[course?.thumbnail_path]

  useEffect(() => {
    if (!id) return
    ;(async () => {
      const s = createClient()
      const { data: { user } } = await s.auth.getUser()
      if (!user) {
        location.href = tenantPath('/login', window.location.pathname)
        return
      }

      const { data: periods, error: pe } = await s.rpc('my_affiliations')
      if (pe) setError(pe.message)
      const l = currentPeriod(periods || [])
      const ids = usablePeriods(periods || []).map(p => p.learner_id)
      setLearner(l)
      setDeparted(!l && ids.length > 0)

      const { data: c, error: ce } = await s.from('courses')
        .select('id,title,summary,description,objectives,programme,validation_info,thumbnail_path,target_audience,duration_minutes,modality,prerequisites,category,level,tags,organizations(name)')
        .eq('id', id).maybeSingle()

      if (ce || !c) {
        setError(ce?.message || 'Formation introuvable')
        setLoading(false)
        return
      }
      setCourse(c)

      const { data: mods } = await s.from('course_modules')
        .select('id,title,description,position,content_type,estimated_minutes')
        .eq('course_id', id).is('retired_at', null).order('position')
      setModules(mods || [])

      if (l) {
        const { data: d } = await s.from('deployments')
          .select('id,status,enrollment_mode,enrollment_requires_approval,available_from,available_until,enrollment_deadline,capacity')
          .eq('course_id', id).eq('target_organization_id', l.organization_id)
          .eq('status', 'available').maybeSingle()
        setDeployment(d)

        if (d) {
          const { data: e } = await s.from('enrollments')
            .select('id,status,progress,completed_at')
            .eq('deployment_id', d.id).eq('learner_id', l.learner_id).maybeSingle()
          setEnrollment(e)
        }
      }

      // Une formation suivie chez un employeur précédent reste accessible.
      const past = (periods || []).filter(p => p.ended_on && ids.includes(p.learner_id))
      if (past.length) {
        const { data: rows } = await s.from('enrollments')
          .select('id,learner_id,status,deployment_id,deployments!inner(course_id)')
          .in('learner_id', past.map(p => p.learner_id)).eq('deployments.course_id', id).neq('status', 'cancelled')
        const e = pickEnrollment(rows || [], periods)
        if (e) setFormer({ id: e.id, deploymentId: e.deployment_id, employer: pastEmployer(e.learner_id, periods) })
      }
      setLoading(false)
    })()
  }, [id])

  async function enroll() {
    if (!deployment || !learner) return
    setBusy(true)
    setError('')
    const s = createClient()
    const { data, error: insertError } = await s.from('enrollments').insert({
      deployment_id: deployment.id,
      learner_id: learner.learner_id,
      enrollment_mode: 'self_service',
      enrollment_source: 'catalog',
      status: deployment.enrollment_requires_approval ? 'pending' : 'enrolled',
      progress: 0
    }).select('id,status,progress').single()

    if (insertError) setError(insertError.message)
    else {
      setEnrollment(data)
      setDone(data.status === 'pending' ? 'Votre demande d’inscription est enregistrée.' : 'Vous êtes maintenant inscrit à cette formation.')
    }
    setBusy(false)
  }

  const objectives = bulletLines(course?.objectives)
  const programme = bulletLines(course?.programme)

  if (loading) return <Shell active="catalog"><div className="card">Chargement de la formation…</div></Shell>

  return (
    <Shell active="catalog">
      <Link className="back-link" href="/catalog">← Retour au catalogue</Link>
      {error && <div className="error">{error}</div>}

      {course && (
        <>
          <div className="detail-hero">
            <div>
              <div className="eyebrow">{course.category || 'FORMATION IFAP'}{course.level ? ' · ' + course.level : ''}</div>
              <h1>{course.title}</h1>
              <p>{course.summary || course.description || 'Une formation pour développer des compétences directement mobilisables.'}</p>
              <div className="detail-meta">
                <span>◷ {formatDuration(course.duration_minutes) || 'Durée variable'}</span>
                <span>◆ {course.modality || 'À distance'}</span>
                {course.target_audience && <span>♙ {course.target_audience}</span>}
              </div>
            </div>
            {image ? <div className="detail-cover"><CoverImage url={image} /></div> : <div className="detail-mark">{initials(course.title)}</div>}
          </div>

          {done && <div className="success">✓ {done}</div>}

          <div className="detail-layout">
            <main>
              {course.summary && course.description && (
                <section className="card">
                  <span className="eyebrow">PRÉSENTATION</span>
                  <h2>Pourquoi cette formation ?</h2>
                  <p className="detail-copy">{course.description}</p>
                </section>
              )}
              <section className="card">
                <span className="eyebrow">CE QUE VOUS ALLEZ APPRENDRE</span>
                <h2>À la fin, vous saurez…</h2>
                {objectives.length
                  ? <ul className="detail-list">{objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>
                  : <p className="detail-copy">Les objectifs pédagogiques seront précisés dans le programme de la formation.</p>}
              </section>
              <section className="card">
                <span className="eyebrow">PROGRAMME</span>
                {programme.length ? (
                  <>
                    <h2>Le déroulé</h2>
                    <ol className="detail-list">{programme.map((step, i) => <li key={i}>{step}</li>)}</ol>
                  </>
                ) : (
                  <>
                    <h2>{modules.length} module{modules.length > 1 ? 's' : ''}</h2>
                    {modules.map((m, i) => (
                      <div className="catalog-module" key={m.id}>
                        <div className="module-number">{i + 1}</div>
                        <div><b>{m.title}</b><p>{m.description || 'Module de formation'}</p></div>
                        <span>{m.estimated_minutes ? m.estimated_minutes + ' min' : ''}</span>
                      </div>
                    ))}
                  </>
                )}
              </section>
              {course.validation_info && (
                <section className="card">
                  <span className="eyebrow">VALIDATION</span>
                  <p className="detail-copy">{course.validation_info}</p>
                </section>
              )}
            </main>

            <aside>
              <div className="card enroll-card">
                <span className="eyebrow">VOTRE PARCOURS</span>
                {enrollment ? (
                  <>
                    <div className="enrolled-state">✓</div>
                    <h2>{enrollment.status === 'pending' ? 'Demande en attente' : enrollment.status === 'cancelled' ? 'Inscription annulée' : 'Vous êtes inscrit'}</h2>
                    <p>Votre progression actuelle : <b>{Math.round(Number(enrollment.progress || 0))}%</b></p>
                    <div className="progress-line"><span style={{ width: Math.min(100, Number(enrollment.progress || 0)) + '%' }} /></div>
                    <Link className="btn" href={withInscription(`/learner/courses/${deployment?.id}`, enrollment.id)}>Accéder à la formation →</Link>
                  </>
                ) : deployment ? (
                  <>
                    <h2>{deployment.enrollment_mode === 'self_service' ? 'Prêt à commencer ?' : 'Inscription gérée'}</h2>
                    <p>{deployment.enrollment_mode === 'self_service' ? 'Cette formation est ouverte à l’auto-inscription.' : 'Votre inscription est gérée par votre organisation.'}</p>
                    {deployment.enrollment_mode === 'self_service' && (
                      <button className="btn" disabled={busy} onClick={enroll}>
                        {busy ? 'Inscription…' : deployment.enrollment_requires_approval ? 'Demander mon inscription →' : 'S’inscrire à la formation →'}
                      </button>
                    )}
                    {deployment.enrollment_mode !== 'self_service' && <span className="badge">👥 Inscription gérée</span>}
                  </>
                ) : departed ? (
                  <>
                    <h2>Inscription indisponible</h2>
                    <p>Vous n’êtes rattaché à aucun employeur pour le moment. Le catalogue reste consultable.</p>
                  </>
                ) : (
                  <>
                    <h2>Formation IFAP</h2>
                    <p>Cette formation n’est pas encore ouverte à l’inscription pour votre organisation.</p>
                    <span className="badge">Disponible sur catalogue</span>
                  </>
                )}
              </div>

              {former && (
                <div className="card">
                  <h2>Déjà suivie</h2>
                  <p>Vous avez une inscription à cette formation faite chez {former.employer}.</p>
                  <Link className="btn secondary" href={withInscription(`/learner/courses/${former.deploymentId}`, former.id)}>Ouvrir ce parcours</Link>
                </div>
              )}

              {course.prerequisites && (
                <div className="card">
                  <span className="eyebrow">PRÉREQUIS</span>
                  <p className="detail-copy">{course.prerequisites}</p>
                </div>
              )}
            </aside>
          </div>
        </>
      )}
    </Shell>
  )
}
