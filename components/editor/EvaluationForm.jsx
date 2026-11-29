'use client'
import { useState } from 'react'
import { TYPE_LABELS, draftError, markCorrect, newQuestion, setType } from '../../lib/evaluation-rules.mjs'

export default function EvaluationForm({ initial, busy, error, onSave, onError, onCancel }) {
  const [draft, setDraft] = useState(() => ({ ...initial, description: initial.description || '' }))
  const locked = Boolean(initial.locked)
  const set = (changes) => setDraft((d) => ({ ...d, ...changes }))
  const question = (i, change) => setDraft((d) => ({ ...d, questions: d.questions.map((q, n) => (n === i ? change(q) : q)) }))

  function submit(e) {
    e.preventDefault()
    const invalid = draftError(draft, locked)
    if (invalid) return onError(invalid)
    onSave(draft)
  }

  return (
    <form className="editor-form evaluation-form" noValidate onSubmit={submit}>
      <div className="card">
        <label>Titre<input value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>Consigne (facultative)<textarea rows="2" value={draft.description} onChange={(e) => set({ description: e.target.value })} /></label>
        <label>Seuil de réussite (%)<input type="number" min="0" max="100" disabled={locked} value={draft.pass_score} onChange={(e) => set({ pass_score: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={draft.is_required} onChange={(e) => set({ is_required: e.target.checked })} /> Obligatoire pour terminer la formation</label>
        {locked && <p className="muted small">Des agents ont répondu : les questions et le seuil ne se modifient plus.</p>}
      </div>
      {draft.questions.map((q, i) => (
        <fieldset className="card" key={i} disabled={locked}>
          <legend>Question {i + 1}</legend>
          <label>Énoncé<textarea rows="2" value={q.text} onChange={(e) => question(i, (x) => ({ ...x, text: e.target.value }))} /></label>
          <div className="evaluation-meta">
            <label>Type<select value={q.type} onChange={(e) => question(i, (x) => setType(x, e.target.value))}>
              {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Points<input type="number" min="0.5" step="0.5" value={q.points} onChange={(e) => question(i, (x) => ({ ...x, points: e.target.value }))} /></label>
          </div>
          <div className="muted small">Cochez {q.type === 'multiple_choice' ? 'les bonnes réponses' : 'la bonne réponse'}.</div>
          {q.options.map((o, n) => (
            <div className="evaluation-answer" key={n}>
              <input type={q.type === 'multiple_choice' ? 'checkbox' : 'radio'} name={`q${i}`} aria-label={`Question ${i + 1}, réponse ${n + 1} juste`}
                checked={o.correct} onChange={(e) => question(i, (x) => markCorrect(x, n, e.target.checked))} />
              <input type="text" aria-label={`Question ${i + 1}, réponse ${n + 1}`} readOnly={q.type === 'true_false'} value={o.text}
                onChange={(e) => question(i, (x) => ({ ...x, options: x.options.map((y, k) => (k === n ? { ...y, text: e.target.value } : y)) }))} />
              {!locked && q.type !== 'true_false' && q.options.length > 2 && <button type="button" className="btn secondary small-btn"
                onClick={() => question(i, (x) => ({ ...x, options: x.options.filter((_, k) => k !== n) }))}>Retirer</button>}
            </div>
          ))}
          {!locked && <div className="actions">
            {q.type !== 'true_false' && <button type="button" className="btn secondary" onClick={() => question(i, (x) => ({ ...x, options: [...x.options, { text: '', correct: false }] }))}>+ Réponse</button>}
            {draft.questions.length > 1 && <button type="button" className="btn secondary" onClick={() => set({ questions: draft.questions.filter((_, n) => n !== i) })}>Supprimer la question {i + 1}</button>}
          </div>}
        </fieldset>
      ))}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        {!locked && <button type="button" className="btn secondary" onClick={() => set({ questions: [...draft.questions, newQuestion()] })}>+ Question</button>}
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Annuler</button>
      </div>
    </form>
  )
}
