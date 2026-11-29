import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { bearerAuthorized, signatureValid, safeNextPath } from '../lib/server-security.mjs'

test('sans secret configuré, aucun appel n’est autorisé', () => {
  assert.equal(bearerAuthorized('', ''), false)
  assert.equal(bearerAuthorized('Bearer ', ''), false)
  assert.equal(bearerAuthorized('Bearer undefined', undefined), false)
})
test('seul le bon jeton passe', () => {
  assert.equal(bearerAuthorized('Bearer s3cret', 's3cret'), true)
  assert.equal(bearerAuthorized('Bearer s3cre', 's3cret'), false)
  assert.equal(bearerAuthorized('s3cret', 's3cret'), false)
  assert.equal(bearerAuthorized(null, 's3cret'), false)
})
test('signature : refusée sans secret, sans signature ou fausse', () => {
  const sig = crypto.createHmac('sha256', 'k').update('corps').digest('hex')
  assert.equal(signatureValid('corps', sig, 'k'), true)
  assert.equal(signatureValid('corps!', sig, 'k'), false)
  assert.equal(signatureValid('corps', sig, ''), false)
  assert.equal(signatureValid('corps', null, 'k'), false)
})
test('redirection après connexion : jamais vers un autre site', () => {
  const origin = 'https://lms.example'
  for (const next of ['//evil.example', '/\\evil.example', '/\t/evil.example', 'https://evil.example', 'javascript:alert(1)', '', null]) {
    assert.equal(safeNextPath(next, origin), '/', JSON.stringify(next))
  }
  assert.equal(safeNextPath('/enroll/abc?x=1', origin), '/enroll/abc?x=1')
  assert.equal(safeNextPath('/', origin), '/')
})
