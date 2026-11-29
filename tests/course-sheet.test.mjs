import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bulletLines, formatDuration, sheetValues, sheetPayload, missingForCatalog, coverError, coverPath, SUMMARY_MAX } from '../lib/course-sheet.mjs'

const complete = { title: 'T', summary: 'A', description: 'D', objectives: 'Identifier', target_audience: 'Agents', duration_minutes: 90, modality: 'En ligne, à votre rythme', thumbnail_path: 'c/i.png' }

test('une ligne par puce, sans les marques saisies', () => {
  assert.deepEqual(bulletLines('- Identifier\n\n • Décrire \n3. Appliquer\n1️⃣ Valider'), ['Identifier', 'Décrire', 'Appliquer', 'Valider'])
  assert.deepEqual(bulletLines(null), [])
})
test('un nombre en tête de phrase reste', () => assert.deepEqual(bulletLines('7 conseils à appliquer'), ['7 conseils à appliquer']))
test('durée lisible', () => {
  assert.equal(formatDuration(45), '45 min')
  assert.equal(formatDuration(60), '1 h')
  assert.equal(formatDuration(90), '1 h 30')
  assert.equal(formatDuration(125), '2 h 05')
  assert.equal(formatDuration(null), '')
  assert.equal(formatDuration(0), '')
})
test('la durée se saisit en heures et minutes', () => {
  const v = sheetValues({ title: 'T', duration_minutes: 90 })
  assert.equal(v.hours, '1'); assert.equal(v.minutes, '30')
  assert.equal(sheetValues({ title: 'T' }).hours, '')
  assert.equal(sheetPayload({ ...v, hours: '2', minutes: '' }).data.duration_minutes, 120)
  assert.equal(sheetPayload({ ...v, hours: '', minutes: '' }).data.duration_minutes, null)
})
test('champs vides enregistrés nuls, mots-clés découpés', () => {
  const { data } = sheetPayload({ ...sheetValues({ title: ' T ' }), summary: '  ', tags: 'budget, finances publiques ,, budget' })
  assert.equal(data.title, 'T'); assert.equal(data.summary, null); assert.deepEqual(data.tags, ['budget', 'finances publiques'])
  assert.ok(!('thumbnail_path' in data) && !('hours' in data))
})
test('saisies refusées', () => {
  const v = sheetValues({ title: 'T' })
  assert.match(sheetPayload({ ...v, title: ' ' }).error, /titre/i)
  assert.match(sheetPayload({ ...v, summary: 'x'.repeat(SUMMARY_MAX + 1) }).error, /accroche/i)
  assert.match(sheetPayload({ ...v, minutes: '75' }).error, /durée/i)
  assert.match(sheetPayload({ ...v, hours: '1.5' }).error, /durée/i)
  assert.match(sheetPayload({ ...v, hours: '-1' }).error, /durée/i)
})
test('minimum pour le catalogue', () => {
  assert.deepEqual(missingForCatalog(complete), [])
  assert.deepEqual(missingForCatalog({ title: 'T', description: ' ' }), ['une image', 'une accroche', 'une présentation', 'des objectifs', 'un public visé', 'une durée', 'une modalité'])
})
test('image : type et poids', () => {
  assert.equal(coverError({ type: 'image/png', size: 1000 }), null)
  assert.match(coverError({ type: 'image/gif', size: 10 }), /JPEG/)
  assert.match(coverError({ type: 'image/png', size: 2 * 1024 * 1024 + 1 }), /2 Mo/)
  assert.match(coverError({ type: 'image/png', size: 0 }), /vide/)
  assert.equal(coverPath('abc', 'image/jpeg', 'u1'), 'abc/u1.jpg')
})
