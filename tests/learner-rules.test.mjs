import test from 'node:test'
import assert from 'node:assert/strict'
import { learnerOverview, moduleState, cardState, resumeTarget } from '../lib/learner-rules.mjs'

const row = (id, status, progress, dep = { status: 'available', courses: { title: 'F' + id } }) => ({ id, status, progress, deployments: dep })

test('formation retirée (déploiement illisible ou archivé) : ni carte, ni « à reprendre »', () => {
  const o = learnerOverview([row('a', 'in_progress', 40, null), row('b', 'enrolled', 0, { status: 'archived', courses: { title: 'B' } }), row('c', 'enrolled', 20)])
  assert.deepEqual(o.cards.map((r) => r.id), ['c'])
  assert.equal(o.next.id, 'c')
  assert.deepEqual([o.active, o.completed, o.average], [1, 0, 20])
})
test('formation terminée puis retirée : comptée, sans carte vide', () => {
  const o = learnerOverview([row('a', 'completed', 100, null)])
  assert.deepEqual([o.cards.length, o.active, o.completed, o.average, o.next], [0, 0, 1, 100, null])
})
test('annulée ignorée ; « à reprendre » saute les parcours clos ou en attente', () => {
  const o = learnerOverview([row('x', 'cancelled', 10), row('d', 'completed', 100), row('p', 'pending', 0), row('v', 'awaiting_validation', 100), row('s', 'started', 30)])
  assert.deepEqual(o.cards.map((r) => r.id), ['d', 'p', 'v', 's'])
  assert.equal(o.next.id, 's')
  assert.deepEqual([o.active, o.completed], [3, 1])
})
test('aucune inscription', () => {
  assert.deepEqual(learnerOverview([]), { cards: [], next: null, active: 0, completed: 0, average: 0 })
})

const res = (id, is_required = true) => ({ id, is_required })
test('module terminé dès que ses ressources obligatoires le sont, sans validation en plus', () => {
  const m = { id: 'm', resources: [res('1'), res('2', false)] }
  assert.deepEqual(moduleState(m, { resources: new Set(['1']), modules: new Set(), status: 'in_progress' }), { done: true, canValidate: false, blocked: false })
  assert.deepEqual(moduleState(m, { resources: new Set(), modules: new Set(), status: 'in_progress' }), { done: false, canValidate: false, blocked: true })
})
test('module sans ressource obligatoire : validation manuelle tant que le parcours est ouvert', () => {
  const m = { id: 'm', resources: [res('2', false)] }
  const base = { resources: new Set(), modules: new Set() }
  assert.equal(moduleState(m, { ...base, status: 'in_progress' }).canValidate, true)
  for (const status of ['completed', 'awaiting_validation', 'cancelled', 'pending']) assert.equal(moduleState(m, { ...base, status }).canValidate, false, status)
  assert.equal(moduleState(m, { ...base, modules: new Set(['m']), status: 'in_progress' }).done, true)
})
test('documents hors module : aucun état de module', () => {
  assert.deepEqual(moduleState({ id: null, resources: [res('1')] }, { resources: new Set(['1']), modules: new Set(), status: 'in_progress' }), { done: false, canValidate: false, blocked: false })
})

test('carte d’une inscription : libellé et action selon l’état réel', () => {
  const c = (status, progress = 0, attested = false) => cardState({ status, progress }, attested)
  assert.deepEqual(c('enrolled'), { label: 'Non commencée', tone: 'new', action: 'Commencer', attestation: false })
  assert.deepEqual(c('started'), { label: 'En cours', tone: 'now', action: 'Reprendre', attestation: false })
  assert.deepEqual(c('in_progress', 40), { label: 'En cours, 40 %', tone: 'now', action: 'Reprendre', attestation: false })
  assert.deepEqual(c('completed', 100, true), { label: 'Terminée', tone: 'done', action: 'Revoir', attestation: true })
  assert.deepEqual(c('completed', 100), { label: 'Terminée', tone: 'done', action: 'Revoir', attestation: false })
  assert.deepEqual(c('awaiting_validation', 100), { label: 'À valider', tone: 'now', action: 'Revoir', attestation: false })
  assert.deepEqual(c('pending'), { label: 'En attente', tone: 'new', action: 'Voir', attestation: false })
})
test('contenu à ouvrir : le premier obligatoire non terminé, sinon le premier', () => {
  const list = [res('a', false), res('b'), res('c')]
  assert.equal(resumeTarget(list, new Set()).id, 'b')
  assert.equal(resumeTarget(list, new Set(['b'])).id, 'c')
  assert.equal(resumeTarget(list, new Set(['b', 'c'])).id, 'a')
  assert.equal(resumeTarget([], new Set()), null)
})
