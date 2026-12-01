import test from 'node:test'
import assert from 'node:assert/strict'
import { tenantPath, tenantSlugFromPath } from '../lib/tenant-path.mjs'

test('extracts an employer slug from its public path', () => {
  assert.equal(tenantSlugFromPath('/espace/province-sud/login'), 'province-sud')
  assert.equal(tenantSlugFromPath('/espace/ifap'), 'ifap')
  assert.equal(tenantSlugFromPath('/login'), null)
})

test('prefixes internal destinations with the current employer space', () => {
  assert.equal(tenantPath('/', '/espace/province-sud/login'), '/espace/province-sud')
  assert.equal(tenantPath('/courses/123', '/espace/province-sud/learner'), '/espace/province-sud/courses/123')
  assert.equal(tenantPath('/login?error=1', '/espace/ifap'), '/espace/ifap/login?error=1')
})

test('does not double-prefix or rewrite external destinations', () => {
  assert.equal(tenantPath('/espace/ifap/login', '/espace/ifap'), '/espace/ifap/login')
  assert.equal(tenantPath('/espace/autre-employeur/courses', '/espace/ifap'), '/espace/ifap')
  assert.equal(tenantPath('https://example.com', '/espace/ifap'), 'https://example.com')
  assert.equal(tenantPath('/login', '/'), '/login')
})


test('rejects malformed tenant slugs and keeps tenant boundaries', () => {
  assert.equal(tenantSlugFromPath('/espace/%2Fadmin/login'), null)
  assert.equal(tenantSlugFromPath('/espace/../login'), null)
  assert.equal(tenantSlugFromPath('/espace/slug_invalide/login'), null)
  assert.equal(tenantPath('/espace/employeur-b/courses', '/espace/employeur-a/login'), '/espace/employeur-a')
})

test('preserves safe internal query strings and fragments', () => {
  assert.equal(
    tenantPath('/courses/42?tab=documents#programme', '/espace/province-sud/login'),
    '/espace/province-sud/courses/42?tab=documents#programme'
  )
  assert.equal(tenantPath('//example.org/path', '/espace/ifap'), '//example.org/path')
  assert.equal(tenantPath('relative/path', '/espace/ifap'), 'relative/path')
})
