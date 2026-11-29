// Brouillon d'une évaluation. La base refait tous les contrôles.
export const TYPE_LABELS = { single_choice: 'Choix unique', multiple_choice: 'Choix multiple', true_false: 'Vrai ou faux' }

const option = (text = '') => ({ text, correct: false })
export const newQuestion = () => ({ text: '', type: 'single_choice', points: 1, explanation: '', options: [option(), option()] })
export const newDraft = () => ({ title: '', description: '', pass_score: 70, is_required: true, questions: [newQuestion()] })

export function setType(question, type) {
  const options = type === 'true_false' ? [option('Vrai'), option('Faux')]
    : question.type === 'true_false' ? [option(), option()]
      : question.options.map((o) => ({ ...o, correct: false }))
  return { ...question, type, options }
}

export function markCorrect(question, index, value) {
  const single = question.type !== 'multiple_choice'
  return { ...question, options: question.options.map((o, i) => (i === index ? { ...o, correct: value } : single && value ? { ...o, correct: false } : o)) }
}

const blank = (v) => !String(v ?? '').trim()

export function draftError(draft, locked = false) {
  if (blank(draft.title)) return 'Donnez un titre à l’évaluation.'
  const score = Number(draft.pass_score)
  if (blank(draft.pass_score) || !(score >= 0 && score <= 100)) return 'Indiquez un seuil de réussite entre 0 et 100.'
  if (locked) return null
  if (!draft.questions?.length) return 'Ajoutez au moins une question.'
  for (const [i, q] of draft.questions.entries()) {
    const at = `Question ${i + 1} : `
    if (blank(q.text)) return at + 'l’énoncé est vide.'
    if (!(Number(q.points) > 0)) return at + 'le nombre de points doit être positif.'
    if (q.options.length < 2) return at + 'proposez au moins deux réponses.'
    if (q.options.some((o) => blank(o.text))) return at + 'une réponse est vide.'
    if (!q.options.some((o) => o.correct)) return at + 'cochez la bonne réponse.'
  }
  return null
}

export function payload(draft, locked) {
  const head = {
    title: draft.title.trim(), description: draft.description?.trim() || null,
    pass_score: Number(draft.pass_score), is_required: Boolean(draft.is_required)
  }
  if (locked) return head
  return {
    ...head,
    questions: draft.questions.map((q) => ({
      text: q.text.trim(), type: q.type, points: Number(q.points), explanation: q.explanation?.trim() || null,
      options: q.options.map((o) => ({ text: o.text.trim(), correct: Boolean(o.correct) }))
    }))
  }
}
