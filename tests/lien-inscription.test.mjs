import test from 'node:test'
import assert from 'node:assert/strict'
import { enrollLinkMessage, enrollLinkSuccess } from '../lib/enroll-link.mjs'
import { loginTarget } from '../lib/safe-path.mjs'

test('chaque refus du lien est expliqué en français', () => {
  for (const code of ['invalid_or_expired_link', 'learner_profile_not_found', 'link_not_available_for_learner', 'enrollment_cancelled', 'authentication_required']) {
    const text = enrollLinkMessage({ message: code })
    assert.ok(text.length > 20 && !text.includes('_'), code)
  }
})
test('règles d’inscription : le message français de la base est conservé ; le reste est masqué', () => {
  assert.equal(enrollLinkMessage({ code: 'P0001', message: 'La capacité du déploiement est atteinte' }), 'La capacité du déploiement est atteinte')
  assert.equal(enrollLinkMessage({ code: '42501', message: 'permission denied for schema app_private' }), 'L’inscription est momentanément impossible. Réessayez plus tard.')
})
test('succès selon l’état rendu', () => {
  assert.match(enrollLinkSuccess({ status: 'enrolled' }).title, /inscrit/)
  assert.match(enrollLinkSuccess({ status: 'pending' }).title, /attente/)
})
test('après connexion : retour à la page demandée, jamais vers un autre site', () => {
  const o = 'https://lms.example'
  assert.equal(loginTarget('?next=%2Fenroll%2Fabc', o), '/enroll/abc')
  assert.equal(loginTarget('', o), '/')
  assert.equal(loginTarget('?next=%2F%5Cevil.example', o), '/')
  assert.equal(loginTarget('?next=https%3A%2F%2Fevil.example', o), '/')
})
