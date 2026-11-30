'use client'
import {tenantPath} from '../../../../lib/tenant-path.mjs'

import Link from '../../../../components/TenantLink'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import Shell from '../../../../components/Shell'
import EvaluationForm from '../../../../components/editor/EvaluationForm'
import { createClient } from '../../../../lib/supabase-browser'
import { canEditCourse, frenchError } from '../../../../lib/deployment-rules.mjs'
import { newDraft, payload } from '../../../../lib/evaluation-rules.mjs'

export default function CourseEvaluations() {
  const { id } = useParams()
  const [course, setCourse] = useState(null)
  const [evaluations, setEvaluations] = useState([])
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const running = useRef(false)

  async function load() {
    const s = createClient()
    const { data: { user } } = await s.auth.getUser()
    if (!user) { location.href = tenantPath('/login', window.location.pathname); return }
    const [c, me] = await Promise.all([
      s.from('courses').select('id,title,owner_organization_id').eq('id', id).maybeSingle(),
      s.from('organization_members').select('organization_id,role').eq('user_id', user.id)
    ])
    if (c.error || me.error) setError(frenchError(c.error || me.error))
    else if (c.data && canEditCourse(c.data, me.data || [])) {
      const list = await s.rpc('get_course_evaluations', { p_course: id })
      if (list.error) setError(frenchError(list.error))
      else { setCourse(c.data); setEvaluations(list.data || []) }
    } else setError('Vous ne pouvez pas modifier les évaluations de cette formation.')
    setLoading(false)
  }

  useEffect(() => { if (id) load() }, [id])

  // Une seule écriture à la fois, même en cas de double clic.
  async function run(name, args, success) {
    if (running.current) return
    running.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      const { error: failure } = await createClient().rpc(name, args)
      if (failure) setError(frenchError(failure))
      else { setMessage(success); setDraft(null); setConfirming(null); await load() }
    } finally { running.current = false; setBusy(false) }
  }

  const save = (value) => run('save_evaluation',
    { p_course: id, p_draft: payload(value, value.locked), p_evaluation: value.id || null }, 'Évaluation enregistrée.')
  const open = (value) => { setError(''); setMessage(''); setConfirming(null); setDraft(value) }

  return (
    <Shell active="courses">
      <div className="top">
        <div>
          <div className="eyebrow">ÉVALUATIONS</div>
          <h1>{loading ? 'Chargement…' : course?.title || 'Évaluations'}</h1>
          <div className="muted">Une évaluation obligatoire doit être réussie pour terminer la formation.</div>
        </div>
        <div className="actions">
          <Link className="btn secondary" href={`/courses/${id}`}>← Retour à la fiche</Link>
          {course && !draft && <button type="button" className="btn" onClick={() => open(newDraft())}>+ Nouvelle évaluation</button>}
        </div>
      </div>
      {message && <div className="success" role="status">{message}</div>}
      {error && !draft && <div className="error" role="alert">{error}</div>}
      {course && draft && <EvaluationForm key={draft.id || 'new'} initial={draft} busy={busy} error={error} onSave={save} onError={setError} onCancel={() => { setDraft(null); setError('') }} />}
      {course && !draft && (evaluations.length === 0 ? <div className="card"><div className="empty">Aucune évaluation pour cette formation.</div></div> : evaluations.map((e) => (
        <div className="card evaluation-item" key={e.id}>
          <div>
            <h2>{e.title}</h2>
            <div className="muted small">{e.questions.length} question(s) · Seuil : {e.pass_score}% · {e.is_required ? 'Obligatoire' : 'Facultative'}</div>
            {e.locked && <div className="muted small">Des agents ont répondu : questions et seuil figés.</div>}
          </div>
          <div className="actions">
            <button type="button" className="btn secondary" disabled={busy} onClick={() => open(e)}>Modifier</button>
            {!e.locked && (confirming === e.id ? <>
              <button type="button" className="btn" disabled={busy} onClick={() => run('delete_evaluation', { p_evaluation: e.id }, 'Évaluation supprimée.')}>Confirmer la suppression</button>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(null)}>Annuler</button>
            </> : <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(e.id)}>Supprimer</button>)}
          </div>
        </div>
      )))}
    </Shell>
  )
}
