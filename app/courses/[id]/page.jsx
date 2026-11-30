'use client'
import {tenantPath} from '../../../lib/tenant-path.mjs'

import Link from '../../../components/TenantLink'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Shell from '../../../components/Shell'
import { createClient } from '../../../lib/supabase-browser'
import {
  deployTargets, enrollmentModes, canManageDeployment, canEditCourse,
  frenchError, NOT_ALLOWED, STATUS_LABELS, MODE_LABELS
} from '../../../lib/deployment-rules.mjs'
import { isCourseOwnerAdmin } from '../../../lib/enrollment-rules.mjs'
import { publishError } from '../../../lib/content-rules.mjs'
import { formatDuration, missingForCatalog } from '../../../lib/course-sheet.mjs'
import { courseStatus, excerpt } from '../../../lib/admin-labels.mjs'

// Actions proposées selon le statut : [statut visé, bouton, confirmation]
const ACTIONS = {
  available: [['closed', 'Clore', 'Confirmer la clôture'], ['archived', 'Archiver', 'Confirmer l’archivage']],
  closed: [['available', 'Rouvrir', 'Confirmer la réouverture'], ['archived', 'Archiver', 'Confirmer l’archivage']],
  archived: [['available', 'Réactiver', 'Confirmer la réactivation']]
}

export default function Course() {
  const { id } = useParams()
  const [course, setCourse] = useState(null)
  const [modules, setModules] = useState([])
  const [resources, setResources] = useState([])
  const [deployments, setDeployments] = useState([])
  const [memberships, setMemberships] = useState([])
  const [clients, setClients] = useState([])
  const [targetOrg, setTargetOrg] = useState('')
  const [enrollmentMode, setEnrollmentMode] = useState('manager')
  const [showDeploy, setShowDeploy] = useState(false)
  const [pending, setPending] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function load() {
    const s = createClient()
    const { data: { user } } = await s.auth.getUser()
    if (!user) { location.href = tenantPath('/login', window.location.pathname); return }
    const [c, m, d, me, cl, rs] = await Promise.all([
      s.from('courses').select('id,title,summary,description,objectives,target_audience,duration_minutes,modality,prerequisites,thumbnail_path,visibility,status,owner_organization_id,organizations(name,kind)').eq('id', id).maybeSingle(),
      s.from('course_modules').select('id,title,description,position,is_required').eq('course_id', id).is('retired_at', null).order('position'),
      s.from('deployments').select('id,status,enrollment_mode,published_at,available_from,available_until,capacity,target_organization_id,initiated_by_organization_id,organizations:target_organization_id(name)').eq('course_id', id).order('published_at'),
      s.from('organization_members').select('organization_id,role,organizations(name,kind)').eq('user_id', user.id),
      s.rpc('list_deployable_organizations'),
      s.from('course_resources').select('id,retired_at').eq('course_id', id)
    ])
    const failed = [c, m, d, me, cl, rs].find(r => r.error)
    if (failed) setError(frenchError(failed.error))
    setCourse(c.data)
    setModules(m.data || [])
    setResources(rs.data || [])
    setDeployments(d.data || [])
    setMemberships(me.data || [])
    setClients(cl.data || [])
    setLoading(false)
  }

  useEffect(() => { if (id) load() }, [id])

  const targets = deployTargets(course, memberships, clients)
  const freeTargets = targets.filter(o => !deployments.some(d => d.target_organization_id === o.id))
  const selectedTarget = freeTargets.some(o => o.id === targetOrg) ? targetOrg : (freeTargets.length === 1 ? freeTargets[0].id : '')
  const modes = enrollmentModes(course, selectedTarget)
  const selectedMode = modes.includes(enrollmentMode) ? enrollmentMode : 'manager'
  const editable = course ? canEditCourse(course, memberships) : false
  const targetName = d => d.organizations?.name || clients.find(o => o.id === d.target_organization_id)?.name || 'Organisation'

  async function run(action, success) {
    setBusy(true)
    setError('')
    setMessage('')
    const { data, error: failure } = await action(createClient())
    // Une mise à jour refusée par la base ne renvoie pas d'erreur, seulement aucune ligne.
    if (failure) setError(frenchError(failure))
    else if (!data?.length) setError(NOT_ALLOWED)
    else { setMessage(success); await load() }
    setBusy(false)
    return !failure && Boolean(data?.length)
  }

  function guardedPublish(values, success) {
    const missing = values.visibility === 'ifap_catalog' ? missingForCatalog(course) : []
    const invalid = missing.length ? `Complétez la fiche avant la mise au catalogue. Il manque : ${missing.join(', ')}.` : publishError(course, resources)
    if (invalid) { setMessage(''); setError(invalid); return }
    return run(s => s.from('courses').update(values).eq('id', id).select('id'), success)
  }
  const publish = () => guardedPublish({ status: 'published' }, 'Formation publiée.')
  const publishCatalog = () => guardedPublish({ status: 'published', visibility: 'ifap_catalog' }, 'Formation publiée au catalogue IFAP.')

  async function deploy(e) {
    e.preventDefault()
    if (!selectedTarget) return
    const ok = await run(s => s.from('deployments').insert({ course_id: id, target_organization_id: selectedTarget, status: 'available', enrollment_mode: selectedMode }).select('id'), 'Déploiement créé.')
    if (ok) { setShowDeploy(false); setTargetOrg('') }
  }

  async function changeStatus(deployment, status) {
    await run(s => s.from('deployments').update({ status }).eq('id', deployment.id).select('id'), `Déploiement : ${STATUS_LABELS[status].toLowerCase()}.`)
    setPending(null)
  }

  return (
    <Shell active="courses">
      <div className="top">
        <div>
          <div className="eyebrow">FORMATION</div>
          <h1>{loading ? 'Chargement…' : course?.title || 'Formation introuvable'}</h1>
          {course && <div className="top-meta"><span>{course.organizations?.name || '—'}</span><span className={`state ${courseStatus(course.status).tone}`}>{courseStatus(course.status).label}</span><span className="state">{course.visibility === 'ifap_catalog' ? 'Catalogue IFAP' : 'Formation privée'}</span></div>}
        </div>
        <div className="actions">
          <Link className="btn secondary" href="/courses">← Formations</Link>
          {isCourseOwnerAdmin(course, memberships) && <Link className="btn secondary" href={`/courses/${id}/suivi`}>Suivi et validation</Link>}
          {editable && <Link className="btn secondary" href={`/courses/${id}/contenu`}>Modifier le contenu</Link>}
          {editable && <Link className="btn secondary" href={`/courses/${id}/evaluations`}>Évaluations</Link>}
          {editable && course.status === 'draft' && <button className="btn" onClick={publish} disabled={busy}>Publier</button>}
          {editable && course.visibility !== 'ifap_catalog' && course.organizations?.kind === 'ifap' && <button className="btn secondary" onClick={publishCatalog} disabled={busy}>Publier au catalogue IFAP</button>}
          {freeTargets.length > 0 && <button className="btn" onClick={() => setShowDeploy(v => !v)}>+ Déployer</button>}
        </div>
      </div>

      {message && <div className="success" role="status">{message}</div>}
      {error && <div className="error" role="alert">{error}</div>}

      {showDeploy && freeTargets.length > 0 && (
        <form className="card form-inline" onSubmit={deploy}>
          <div><b>Nouveau déploiement</b><div className="muted small">Choisissez l’organisation destinataire.</div></div>
          <select aria-label="Organisation destinataire" value={selectedTarget} onChange={e => setTargetOrg(e.target.value)} required>
            <option value="">Organisation…</option>
            {freeTargets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <select aria-label="Mode d’inscription" value={selectedMode} onChange={e => setEnrollmentMode(e.target.value)}>
            {modes.map(m => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
          </select>
          <button className="btn" disabled={busy || !selectedTarget}>Créer</button>
        </form>
      )}

      {course && (
        <>
          <div className="card course-summary">
            <p>{course.summary || excerpt(course)}</p>
            {editable && missingForCatalog(course).length > 0 && <p className="muted small">Fiche incomplète : il manque {missingForCatalog(course).join(', ')}. <Link href={`/courses/${id}/contenu`}>Compléter la fiche</Link></p>}
            <dl className="stat-strip">
              <K label="Durée" value={formatDuration(course.duration_minutes) || '—'} />
              <K label="Modalité" value={course.modality || '—'} />
              <K label="Public" value={course.target_audience || '—'} />
              <K label="Déploiements" value={deployments.length} />
            </dl>
          </div>
          <div className="grid2 course-panels">
            <div className="card">
              <h2>Parcours</h2>
              {modules.length === 0 ? <div className="empty">Aucun module pour le moment.</div> : modules.map((m, i) => (
                <div key={m.id} className="course-row">
                  <div className="course-icon">{i + 1}</div>
                  <div><b>{m.title}</b><div className="muted small">{m.description || 'Module'} · {m.is_required ? 'Obligatoire' : 'Optionnel'}</div></div>
                </div>
              ))}
            </div>
            <div className="card">
              <h2>Déploiements</h2>
              {deployments.length === 0 ? <div className="empty">Aucun déploiement.</div> : deployments.map(d => (
                <div key={d.id} className="course-row" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <b>{targetName(d)}</b>
                    <div className="muted small">
                      {STATUS_LABELS[d.status] || d.status} · {MODE_LABELS[d.enrollment_mode] || d.enrollment_mode} · {d.capacity || 'sans capacité'}
                      {d.available_from ? ` · à partir du ${new Date(d.available_from).toLocaleDateString('fr-FR')}` : ''}
                    </div>
                  </div>
                  <div className="actions">
                    <Link className="btn secondary" href={`/deployments/${d.id}`}>Inscriptions</Link>
                    <Link className="btn secondary" href={`/sessions?deployment=${d.id}`}>Sessions</Link>
                    {canManageDeployment(d, memberships) && (pending?.id === d.id ? (
                      <>
                        <button className="btn" disabled={busy} onClick={() => changeStatus(d, pending.status)}>{pending.confirm}</button>
                        <button className="btn secondary" disabled={busy} onClick={() => setPending(null)}>Annuler</button>
                      </>
                    ) : (ACTIONS[d.status] || []).map(([status, label, confirm]) => (
                      <button key={status} className="btn secondary" disabled={busy} onClick={() => setPending({ id: d.id, status, confirm })}>{label}</button>
                    )))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Shell>
  )
}

function K({ label, value }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
