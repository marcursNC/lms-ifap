// Attestation PDF et vérification publique.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attestationData, attestationFileName, formatDate, formatDuration, verificationState } from '../lib/attestation-rules.mjs'
import { buildAttestationPdf } from '../lib/attestation-pdf.mjs'

const root = new URL('../', import.meta.url)
const bytes = path => readFileSync(new URL(path, root))
const fonts = { regular: bytes('public/fonts/LiberationSans-Regular.ttf'), bold: bytes('public/fonts/LiberationSans-Bold.ttf') }
const token = '0ce7734d-f0f4-4f6d-9075-e6a476524519'
const row = (extra = {}) => ({
  certificate_number: 'IFAP-2026-89A92011B0', issued_at: '2026-11-27T20:00:00Z', revoked_at: null, issuer_name: 'IFAP',
  verification_url: `/verify/${token}`,
  enrollments: { completed_at: '2026-11-27T20:00:00Z', learners: { first_name: 'Stagiaire', last_name: 'Test 1' },
    deployments: { courses: { title: 'Rédiger un acte administratif', duration_minutes: 90 } } },
  ...extra,
})
const textOf = pdf => {
  const file = join(mkdtempSync(join(tmpdir(), 'att-')), 'a.pdf')
  writeFileSync(file, pdf)
  return execFileSync('pdftotext', ['-layout', file, '-']).toString()
}

test('les dates sont celles de Nouméa', () => {
  assert.equal(formatDate('2026-11-27T20:00:00Z'), '28 novembre 2026')
})
test('la durée est lisible, absente si inconnue', () => {
  assert.equal(formatDuration(90), '1 h 30')
  assert.equal(formatDuration(420), '7 h')
  assert.equal(formatDuration(45), '45 min')
  assert.equal(formatDuration(null), '')
  assert.equal(formatDuration(0), '')
})
test('une attestation complète donne les données du document', () => {
  const d = attestationData(row(), 'https://lms.example')
  assert.equal(d.learnerName, 'Stagiaire Test 1')
  assert.equal(d.verifyUrl, `https://lms.example/verify/${token}`)
})
test('pas de document pour une attestation révoquée', () => {
  assert.throws(() => attestationData(row({ revoked_at: '2026-11-28T00:00:00Z' }), 'https://x'), /révoquée/)
})
test('pas de document incomplet', () => {
  for (const extra of [{ issuer_name: null }, { verification_url: null },
    { enrollments: { completed_at: '2026-11-27T20:00:00Z', learners: null, deployments: { courses: { title: 'T' } } } },
    { enrollments: { completed_at: '2026-11-27T20:00:00Z', learners: { first_name: 'A', last_name: 'B' }, deployments: null } }])
    assert.throws(() => attestationData(row(extra), 'https://x'), /incompl/)
})
test('nom de fichier sûr', () => {
  assert.equal(attestationFileName('IFAP-2026-89A92011B0'), 'attestation-IFAP-2026-89A92011B0.pdf')
  assert.equal(attestationFileName('../a b'), 'attestation-ab.pdf')
})
test('le PDF porte toutes les mentions, en une page A4', { skip: !existsSync('/usr/bin/pdftotext') }, async () => {
  const pdf = await buildAttestationPdf(attestationData(row(), 'https://lms.example'), fonts)
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), '%PDF-')
  const text = textOf(pdf)
  for (const s of ['IFAP', 'Attestation de suivi de formation', 'Stagiaire Test 1', 'Rédiger un acte administratif',
    '28 novembre 2026', '1 h 30', 'IFAP-2026-89A92011B0', `https://lms.example/verify/${token}`]) assert.ok(text.includes(s), s)
  assert.equal((text.match(/\f/g) || []).length, 1)
})
test('noms océaniens et titres très longs tiennent sans erreur', { skip: !existsSync('/usr/bin/pdftotext') }, async () => {
  const long = 'Sécuriser la commande publique en Nouvelle-Calédonie '.repeat(5).trim()
  const data = attestationData(row({ enrollments: { completed_at: '2026-11-27T20:00:00Z',
    learners: { first_name: 'Mālia', last_name: 'Wāheo-Qaeze' }, deployments: { courses: { title: long } } } }), 'https://lms.example')
  const text = textOf(await buildAttestationPdf(data, fonts)).replace(/\s+/g, ' ')
  assert.ok(text.includes('Mālia Wāheo-Qaeze'))
  assert.ok(text.includes(long))
  assert.ok(!text.includes('Durée'))
})
test('état de la vérification publique', () => {
  const found = { data: [{ certificate_number: 'X', revoked_at: null }] }
  assert.equal(verificationState(found).state, 'valid')
  assert.equal(verificationState({ data: [{ revoked_at: '2026-11-28' }] }).state, 'revoked')
  assert.equal(verificationState({ data: [] }).state, 'unknown')
  assert.equal(verificationState({ error: { code: '22P02' } }).state, 'unknown')
  assert.equal(verificationState({ error: { code: '42501' } }).state, 'error')
})
test('la page publique existe, sans compte ni cadre applicatif', () => {
  const page = bytes('app/verify/[token]/page.jsx').toString() + bytes('app/verify/[token]/Verification.jsx').toString()
  assert.match(page, /rpc\('verify_attestation'/)
  assert.doesNotMatch(page, /Shell|getUser|\/login/)
  assert.match(page, /index:\s*false/)
})
test('le téléchargement ne dépend plus d’un fichier stocké', () => {
  const page = bytes('app/certificates/page.jsx').toString()
  assert.doesNotMatch(page, /createSignedUrl|alert\(/)
  assert.match(page, /buildAttestationPdf/)
})
