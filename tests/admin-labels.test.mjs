import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { courseStatus, sessionModeLabel, excerpt, noCertificateText } from '../lib/admin-labels.mjs'

test('l’état d’une formation s’affiche en français', () => {
  assert.deepEqual(courseStatus('published'), { label: 'Publiée', tone: 'done' })
  assert.deepEqual(courseStatus('draft'), { label: 'Brouillon', tone: 'now' })
  assert.deepEqual(courseStatus('archived'), { label: 'Archivée', tone: '' })
  assert.deepEqual(courseStatus(undefined), { label: '—', tone: '' })
})

test('la modalité d’une session s’affiche en français', () => {
  assert.equal(sessionModeLabel('presentiel'), 'Présentiel')
  assert.equal(sessionModeLabel('visio'), 'Visio')
  assert.equal(sessionModeLabel('hybride'), 'Hybride')
  assert.equal(sessionModeLabel(null), '—')
})

test('la liste des formations montre l’accroche, sinon un extrait court de la présentation', () => {
  assert.equal(excerpt({ summary: 'Une accroche.', description: 'Longue présentation' }), 'Une accroche.')
  assert.equal(excerpt({ description: '\nPremière ligne.\nSeconde ligne.' }), 'Première ligne.')
  const long = excerpt({ description: 'mot '.repeat(100) })
  assert.ok(long.length <= 141, String(long.length))
  assert.match(long, /mot…$/)
  assert.equal(excerpt({ description: 'a'.repeat(200) }), `${'a'.repeat(140)}…`)
  assert.equal(excerpt({ summary: '  ', description: null }), 'Sans description')
})

test('une liste d’attestations vide est expliquée selon le profil', () => {
  assert.match(noCertificateText(true), /Vous n’avez pas encore d’attestation/)
  assert.match(noCertificateText(false), /votre compte peut consulter/)
})

test('le bouton de connexion porte le style de la charte', () => {
  const page = readFileSync(new URL('../app/login/page.jsx', import.meta.url), 'utf8')
  assert.match(page, /<button type="submit" className="btn[ "]/)
})
