import test from 'node:test'
import assert from 'node:assert/strict'
import { newDraft, newQuestion, setType, markCorrect, draftError, payload } from '../lib/evaluation-rules.mjs'

const filled = (type = 'single_choice') => {
  const q = { ...setType(newQuestion(), type), text: 'Question' }
  q.options = q.options.map((o, i) => ({ ...o, text: o.text || 'R' + i }))
  return markCorrect(q, 0, true)
}
const draft = (...questions) => ({ ...newDraft(), title: 'Quiz', questions })

test('un brouillon neuf : une question, seuil 70, obligatoire', () => {
  const d = newDraft()
  assert.deepEqual([d.pass_score, d.is_required, d.questions.length, d.questions[0].options.length], [70, true, 1, 2])
})
test('vrai ou faux : deux réponses toutes prêtes', () => {
  const q = setType(markCorrect(newQuestion(), 0, true), 'true_false')
  assert.deepEqual(q.options.map((o) => [o.text, o.correct]), [['Vrai', false], ['Faux', false]])
})
test('choix unique : cocher une réponse décoche les autres', () => {
  let q = markCorrect(newQuestion(), 0, true)
  q = markCorrect(q, 1, true)
  assert.deepEqual(q.options.map((o) => o.correct), [false, true])
})
test('choix multiple : plusieurs bonnes réponses ; revenir au choix unique remet à zéro', () => {
  let q = setType(newQuestion(), 'multiple_choice')
  q = markCorrect(markCorrect(q, 0, true), 1, true)
  assert.deepEqual(q.options.map((o) => o.correct), [true, true])
  assert.deepEqual(setType(q, 'single_choice').options.map((o) => o.correct), [false, false])
})
test('brouillon complet accepté', () => {
  assert.equal(draftError(draft(filled(), filled('multiple_choice'), filled('true_false'))), null)
})
test('messages nommant la question fautive', () => {
  const bad = (change) => draftError(draft(filled(), change(filled())))
  assert.match(draftError({ ...draft(filled()), title: ' ' }), /titre/)
  for (const score of ['', -1, 101, 'abc']) assert.match(draftError({ ...draft(filled()), pass_score: score }), /seuil/, String(score))
  assert.match(draftError(draft()), /au moins une question/)
  assert.match(bad((q) => ({ ...q, text: '' })), /Question 2 : l’énoncé/)
  assert.match(bad((q) => ({ ...q, points: 0 })), /Question 2 : .*points/)
  assert.match(bad((q) => ({ ...q, options: q.options.slice(0, 1) })), /Question 2 : .*deux réponses/)
  assert.match(bad((q) => ({ ...q, options: [q.options[0], { text: ' ', correct: false }] })), /Question 2 : une réponse est vide/)
  assert.match(bad((q) => ({ ...q, options: q.options.map((o) => ({ ...o, correct: false })) })), /Question 2 : cochez/)
})
test('envoi : nombres convertis, textes nettoyés, sans identifiants', () => {
  const p = payload({ ...draft({ ...filled(), id: 'x', points: '2', text: ' Q ' }), id: 'e', pass_score: '60' }, false)
  assert.equal(p.pass_score, 60)
  assert.deepEqual([p.questions[0].text, p.questions[0].points, 'id' in p.questions[0], 'id' in p], ['Q', 2, false, false])
})
test('évaluation verrouillée : pas de questions envoyées, ni contrôlées', () => {
  const d = { ...draft(), title: 'Quiz' }
  assert.equal(draftError(d, true), null)
  assert.deepEqual(Object.keys(payload(d, true)).sort(), ['description', 'is_required', 'pass_score', 'title'])
})
