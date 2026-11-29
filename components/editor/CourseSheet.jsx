'use client'
import { useEffect, useState } from 'react'
import CourseCard from '../CourseCard'
import { useCoverUrls } from '../CourseCover'
import { CATEGORIES, LEVELS, MODALITIES, SUMMARY_MAX, COVER_TYPES, sheetValues, sheetPayload, missingForCatalog, bulletLines } from '../../lib/course-sheet.mjs'

// Une valeur déjà enregistrée hors liste reste proposée.
const options = (list, current) => current && !list.includes(current) ? [current, ...list] : list

export default function CourseSheet({ course, busy, onSave, onError, onCover, onRemoveCover }) {
  const [values, setValues] = useState(() => sheetValues(course))
  const [confirmImage, setConfirmImage] = useState(false)
  const image = useCoverUrls([course.thumbnail_path])[course.thumbnail_path]
  useEffect(() => setConfirmImage(false), [course.thumbnail_path])

  const draft = sheetPayload(values).data
  const preview = { ...course, ...(draft || { ...values, duration_minutes: course.duration_minutes, tags: course.tags }) }
  const missing = missingForCatalog(preview)
  const field = key => ({ value: values[key], onChange: e => setValues(v => ({ ...v, [key]: e.target.value })) })

  function submit(e) {
    e.preventDefault()
    const { data, error } = sheetPayload(values)
    if (error) return onError(error)
    onSave(data)
  }
  const select = (key, label, list) => (
    <label>{label}
      <select {...field(key)}><option value="">—</option>{options(list, values[key]).map(o => <option key={o} value={o}>{o}</option>)}</select>
    </label>
  )
  const area = (key, label, rows, help) => (
    <div>
      <label>{label}<textarea rows={rows} aria-describedby={`aide-${key}`} {...field(key)} /></label>
      <p id={`aide-${key}`} className="muted small">{help}</p>
    </div>
  )

  return (
    <div className="sheet">
      <form className="editor-form" noValidate onSubmit={submit}>
        <h2>Fiche de la formation</h2>
        <p className={missing.length ? 'sheet-status' : 'sheet-status ready'} role="note">
          {missing.length ? `Pour le catalogue, il manque : ${missing.join(', ')}.` : 'La fiche est complète pour le catalogue.'}
        </p>

        <fieldset className="sheet-block">
          <legend>1. Donner envie</legend>
          <label>Titre<input {...field('title')} /></label>
          <label>Image de couverture
            <input type="file" accept={Object.keys(COVER_TYPES).join(',')} disabled={busy}
              onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onCover(file) }} />
          </label>
          <p className="muted small">Format paysage (1200 × 600), JPEG, PNG ou WebP, 2 Mo au plus. Elle est enregistrée dès son choix. Utilisez une image dont vous avez les droits.</p>
          {course.thumbnail_path && (confirmImage
            ? <div className="actions"><button type="button" className="btn" disabled={busy} onClick={onRemoveCover}>Confirmer le retrait de l’image</button><button type="button" className="btn secondary" onClick={() => setConfirmImage(false)}>Annuler</button></div>
            : <button type="button" className="btn secondary sheet-small" disabled={busy} onClick={() => setConfirmImage(true)}>Retirer l’image</button>)}
          <div>
            <label>Accroche<textarea rows="3" maxLength={SUMMARY_MAX} aria-describedby="aide-summary" {...field('summary')} /></label>
            <p id="aide-summary" className="muted small">Le bénéfice pour l’agent, en une ou deux phrases. {values.summary.length} / {SUMMARY_MAX}</p>
          </div>
          {area('description', 'Présentation', 6, 'Partez d’une situation de travail, puis dites ce que la formation change. Deux ou trois courts paragraphes.')}
        </fieldset>

        <fieldset className="sheet-block">
          <legend>2. Dire ce que l’on saura faire</legend>
          {area('objectives', 'Objectifs', 5, `Un objectif par ligne, commençant par un verbe d’action : identifier, rédiger, appliquer… ${bulletLines(values.objectives).length} objectif(s).`)}
          {area('programme', 'Programme', 5, 'Une étape par ligne. Laissé vide, la fiche affiche la liste des modules.')}
          {area('validation_info', 'Validation', 2, 'Comment la formation est validée : quiz, seuil, attestation.')}
        </fieldset>

        <fieldset className="sheet-block">
          <legend>3. Informations pratiques</legend>
          <label>Public visé<input {...field('target_audience')} /></label>
          {area('prerequisites', 'Prérequis', 2, 'Écrivez « Aucun » s’il n’y en a pas.')}
          <div className="sheet-row">
            <label>Durée : heures<input inputMode="numeric" {...field('hours')} /></label>
            <label>Durée : minutes<input inputMode="numeric" {...field('minutes')} /></label>
          </div>
          {select('modality', 'Modalité', MODALITIES)}
          <div className="sheet-row">
            {select('category', 'Catégorie', CATEGORIES)}
            {select('level', 'Niveau', LEVELS)}
          </div>
          <label>Mots-clés (séparés par des virgules)<input {...field('tags')} /></label>
        </fieldset>

        <button type="submit" className="btn" disabled={busy}>Enregistrer la fiche</button>
      </form>

      <aside className="sheet-preview" aria-label="Aperçu de la carte">
        <span className="eyebrow">APERÇU AU CATALOGUE</span>
        <CourseCard course={preview} image={image} />
      </aside>
    </div>
  )
}
