import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { courseStatus, sessionModeLabel, excerpt, noCertificateText, stateFilters, byState, overview, scopeText } from '../lib/admin-labels.mjs'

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

test('les filtres de la liste comptent et trient les formations par état', () => {
  const rows = [{ id: 1, status: 'published' }, { id: 2, status: 'draft' }, { id: 3, status: 'published' }]
  assert.deepEqual(stateFilters(rows).map(f => [f.key, f.label, f.count]), [['all', 'Toutes', 3], ['published', 'Publiées', 2], ['draft', 'Brouillons', 1]])
  assert.deepEqual(byState(rows, 'draft').map(r => r.id), [2])
  assert.equal(byState(rows, 'all').length, 3)
})

test('le filtre des archivées n’apparaît que s’il y en a', () => {
  assert.deepEqual(stateFilters([{ status: 'archived' }]).map(f => f.key), ['all', 'published', 'draft', 'archived'])
})

test('la vue d’ensemble ne compte que les attestations en cours de validité', () => {
  const figures = overview({
    courses: [{ status: 'published' }, { status: 'draft' }],
    enrollments: [{ status: 'completed' }, { status: 'in_progress' }],
    certificates: [{ revoked_at: null }, { revoked_at: '2026-11-29' }]
  })
  assert.deepEqual(figures.map(f => [f.label, f.value]), [['Formations publiées', 1], ['Inscriptions', 2], ['Inscriptions terminées', 1], ['Attestations en cours de validité', 1]])
})

test('le sous-titre du pilotage rappelle le périmètre filtré', () => {
  assert.equal(scopeText('', 'all'), 'Toutes les organisations de votre périmètre, depuis le début')
  assert.equal(scopeText('Collectivité de démonstration', '30'), 'Collectivité de démonstration, 30 derniers jours')
})
