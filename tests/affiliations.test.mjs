import test from 'node:test'
import assert from 'node:assert/strict'
import { isLearnerAccount, currentPeriod, usablePeriods, periodText, pastEmployer, pickEnrollment, withInscription } from '../lib/affiliations.mjs'

const old = { learner_id: 'l1', organization_name: 'Commune A', started_on: '2025-01-01', ended_on: '2026-03-12', is_active: true }
const now = { learner_id: 'l2', organization_name: 'Province B', started_on: '2026-03-12', ended_on: null, is_active: true }

test('menu : stagiaire ou compte sans appartenance ; rôle encore inconnu : ni l’un ni l’autre', () => {
  assert.equal(isLearnerAccount('learner'), true)
  assert.equal(isLearnerAccount(''), true)
  for (const role of ['trainer', 'org_admin', 'platform_admin', null]) assert.equal(isLearnerAccount(role), false)
})
test('période en cours, ou aucune après un départ', () => {
  assert.equal(currentPeriod([old, now]), now)
  assert.equal(currentPeriod([old]), null)
  assert.equal(currentPeriod([{ ...now, is_active: false }]), null)
})
test('une fiche suspendue n’ouvre rien', () => {
  assert.deepEqual(usablePeriods([{ ...old, is_active: false }, now]), [now])
})
test('dates d’une période, sans décalage de jour', () => {
  assert.equal(periodText(now), 'Depuis le 12 mars 2026')
  assert.equal(periodText(old), 'Du 1er janvier 2025 au 12 mars 2026')
})
test('employeur nommé seulement pour une période terminée', () => {
  assert.equal(pastEmployer('l1', [now, old]), 'Commune A')
  assert.equal(pastEmployer('l2', [now, old]), '')
  assert.equal(pastEmployer('inconnue', [now, old]), '')
})

const e = (id, learner_id, status = 'enrolled') => ({ id, learner_id, status })
test('inscription désignée par l’adresse', () => {
  const rows = [e('e1', 'l1'), e('e2', 'l2')]
  assert.equal(pickEnrollment(rows, [now, old], 'e1').id, 'e1')
  assert.equal(pickEnrollment(rows, [now, old], 'absente'), null)
})
test('sans désignation : la période en cours, quel que soit l’ordre reçu', () => {
  assert.equal(pickEnrollment([e('e1', 'l1'), e('e2', 'l2')], [old, now]).id, 'e2')
})
test('sans désignation : une inscription annulée passe après une inscription ouverte', () => {
  assert.equal(pickEnrollment([e('e2', 'l2', 'cancelled'), e('e1', 'l1')], [now, old]).id, 'e1')
})
test('sans employeur : la période la plus récente ; aucune inscription : rien', () => {
  const older = { ...old, learner_id: 'l0', started_on: '2020-01-01', ended_on: '2024-12-31' }
  assert.equal(pickEnrollment([e('e0', 'l0'), e('e1', 'l1')], [older, old]).id, 'e1')
  assert.equal(pickEnrollment([], [now]), null)
})
test('une inscription d’une fiche suspendue ou étrangère est ignorée', () => {
  assert.equal(pickEnrollment([e('e1', 'l1'), e('x', 'autre')], [{ ...old, is_active: false }, now]), null)
})
test('adresse qui désigne l’inscription', () => {
  assert.equal(withInscription('/learner/courses/d1', 'e1'), '/learner/courses/d1?inscription=e1')
  assert.equal(withInscription('/learner/courses/d1', null), '/learner/courses/d1')
})

test('lien d’inscription après un départ : le refus parle de l’employeur', async () => {
  const { enrollLinkMessage } = await import('../lib/enroll-link.mjs')
  assert.match(enrollLinkMessage({ message: 'learner_profile_not_found' }), /aucun employeur/i)
})
