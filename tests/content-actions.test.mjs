import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addModule, addLink, addPdf, removeItem, saveOrder, updateItem, saveCover, removeCover } from '../lib/content-actions.mjs'
import { NOT_ALLOWED } from '../lib/deployment-rules.mjs'

// Faux client : note les appels et répond ce qu'on lui demande.
function fake({ upload = {}, write = { data: [{ id: 'x' }] }, rpc = { data: null } } = {}) {
  const calls = []
  const query = table => {
    const q = {
      insert: v => { calls.push(['insert', table, v]); return q },
      update: v => { calls.push(['update', table, v]); return q },
      eq: () => q,
      select: async () => write
    }
    return q
  }
  return {
    calls,
    from: query,
    rpc: async (name, args) => { calls.push(['rpc', name, args]); return rpc },
    storage: { from: bucket => ({
      upload: async (path, file, options) => { calls.push(['upload', bucket, path, options]); return upload },
      remove: async paths => { calls.push(['remove', bucket, paths]); return {} }
    }) }
  }
}
const pdf = { name: 'a.pdf', type: 'application/pdf', size: 10 }
const base = { courseId: 'c', moduleId: 'm', title: ' Guide ', required: true, position: 1 }

test('module et lien', async () => {
  const s = fake()
  assert.deepEqual(await addModule(s, 'c', ' Accueil ', 1), { error: null })
  assert.deepEqual(s.calls[0], ['insert', 'course_modules', { course_id: 'c', title: 'Accueil', position: 1, content_type: 'module' }])
  assert.equal((await addLink(s, { ...base, url: ' https://ifap.nc ' })).error, null)
  assert.equal(s.calls[1][2].external_url, 'https://ifap.nc')
  assert.equal(s.calls[1][2].resource_type, 'link')
})

test('lien et titre invalides : aucun appel', async () => {
  const s = fake()
  assert.match((await addLink(s, { ...base, url: 'http://ifap.nc' })).error, /https/)
  assert.match((await addLink(s, { ...base, title: '  ', url: 'https://ifap.nc' })).error, /titre/)
  assert.match((await addPdf(s, { ...base, file: { ...pdf, type: 'image/png' }, uuid: 'u' })).error, /PDF/)
  assert.equal(s.calls.length, 0)
})

test('addPdf : envoi puis enregistrement', async () => {
  const s = fake()
  assert.equal((await addPdf(s, { ...base, file: pdf, uuid: 'u' })).error, null)
  assert.deepEqual(s.calls[0].slice(0, 3), ['upload', 'course-resources', 'c/u.pdf'])
  assert.equal(s.calls[1][2].storage_path, 'c/u.pdf')
  assert.equal(s.calls.length, 2)
})

test('addPdf : enregistrement refusé → fichier supprimé', async () => {
  for (const write of [{ error: { code: '42501' } }, { data: [] }]) {
    const s = fake({ write })
    assert.equal((await addPdf(s, { ...base, file: pdf, uuid: 'u' })).error, NOT_ALLOWED)
    assert.deepEqual(s.calls.at(-1), ['remove', 'course-resources', ['c/u.pdf']])
  }
})

test('addPdf : envoi refusé → aucune insertion', async () => {
  const s = fake({ upload: { error: { message: 'new row violates row-level security policy' } } })
  assert.ok((await addPdf(s, { ...base, file: pdf, uuid: 'u' })).error)
  assert.equal(s.calls.length, 1)
})

test('retrait : le fichier n’est supprimé que si la ligne l’est', async () => {
  const item = { id: 'r', storage_path: 'c/u.pdf' }
  const retired = fake({ rpc: { data: 'retired' } })
  assert.deepEqual(await removeItem(retired, 'resource', item), { error: null, outcome: 'retired' })
  assert.equal(retired.calls.length, 1)
  const deleted = fake({ rpc: { data: 'deleted' } })
  await removeItem(deleted, 'resource', item)
  assert.deepEqual(deleted.calls.at(-1), ['remove', 'course-resources', ['c/u.pdf']])
  const module = fake({ rpc: { data: 'deleted' } })
  await removeItem(module, 'module', { id: 'm', resources: [item, { id: 'l' }] })
  assert.deepEqual(module.calls.at(-1), ['remove', 'course-resources', ['c/u.pdf']])
  const refused = fake({ rpc: { error: { code: 'P0001', message: 'Cet élément est déjà retiré' } } })
  assert.equal((await removeItem(refused, 'resource', item)).error, 'Cet élément est déjà retiré')
})

test('mise à jour sans ligne → refus ; ordre transmis', async () => {
  assert.equal((await updateItem(fake({ write: { data: [] } }), 'course_modules', 'm', { title: 'T' })).error, NOT_ALLOWED)
  const s = fake()
  assert.equal((await saveOrder(s, 'c', ['m'], ['r'])).error, null)
  assert.deepEqual(s.calls[0], ['rpc', 'reorder_course_content', { p_course: 'c', p_modules: ['m'], p_resources: ['r'] }])
})

test('retrait d’un module SCORM supprimé : ses fichiers partent aussi', async () => {
  for (const [kind, item] of [['resource', { id: 'r', course_id: 'c', resource_type: 'scorm' }],
    ['module', { id: 'm', course_id: 'c', resources: [{ id: 'r', resource_type: 'scorm' }] }]]) {
    const s = fake({ rpc: { data: 'deleted' } })
    const cleaned = []
    await removeItem(s, kind, item, async (_, courseId) => cleaned.push(courseId))
    assert.deepEqual(cleaned, ['c'])
    assert.ok(!s.calls.some(c => c[0] === 'remove'))
  }
  for (const [data, type] of [['retired', 'scorm'], ['deleted', 'pdf']]) {
    const cleaned = []
    await removeItem(fake({ rpc: { data } }), 'resource', { id: 'r', course_id: 'c', resource_type: type }, async () => cleaned.push(1))
    assert.equal(cleaned.length, 0)
  }
})

const png = { type: 'image/png', size: 10 }
test('image : envoi, rattachement, ancienne supprimée', async () => {
  const s = fake()
  assert.deepEqual(await saveCover(s, 'c', png, 'u1', 'c/old.jpg'), { error: null })
  assert.deepEqual(s.calls.map(c => c[0]), ['upload', 'update', 'remove'])
  assert.deepEqual(s.calls[0].slice(1, 3), ['course-covers', 'c/u1.png'])
  assert.deepEqual(s.calls[1][2], { thumbnail_path: 'c/u1.png' })
  assert.deepEqual(s.calls[2][2], ['c/old.jpg'])
})
test('image refusée : aucun appel', async () => {
  const s = fake()
  assert.match((await saveCover(s, 'c', { type: 'image/gif', size: 1 }, 'u1')).error, /JPEG/)
  assert.deepEqual(s.calls, [])
})
test('image : rattachement refusé, le fichier envoyé est retiré et l’ancienne gardée', async () => {
  const s = fake({ write: { data: [] } })
  assert.equal((await saveCover(s, 'c', png, 'u1', 'c/old.jpg')).error, NOT_ALLOWED)
  assert.deepEqual(s.calls.at(-1), ['remove', 'course-covers', ['c/u1.png']])
})
test('image : envoi en échec, fiche inchangée', async () => {
  const s = fake({ upload: { error: { message: 'x' } } })
  assert.match((await saveCover(s, 'c', png, 'u1')).error, /échoué/)
  assert.deepEqual(s.calls.map(c => c[0]), ['upload'])
})
test('retrait de l’image', async () => {
  const s = fake()
  assert.deepEqual(await removeCover(s, 'c', 'c/old.jpg'), { error: null })
  assert.deepEqual(s.calls[0][2], { thumbnail_path: null })
  assert.deepEqual(s.calls[1], ['remove', 'course-covers', ['c/old.jpg']])
})
