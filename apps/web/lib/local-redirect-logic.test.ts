import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localPath } from './local-redirect-logic'

test('keeps a same-site path with its query and hash', () => {
  assert.equal(localPath('/org/spiritb'), '/org/spiritb')
  assert.equal(localPath('/auth/login?handoff=failed'), '/auth/login?handoff=failed')
  assert.equal(localPath('/org/x?a=1#top'), '/org/x?a=1#top')
})

test('adds params, encoded, next to any already in the path', () => {
  assert.equal(localPath('/auth/login', { next: '/org/servers' }), '/auth/login?next=%2Forg%2Fservers')
  assert.equal(localPath('/auth/login?env=staging', { next: '/org' }), '/auth/login?env=staging&next=%2Forg')
})

test('never yields another site: protocol-relative, backslash, absolute and bare targets become /', () => {
  for (const bad of ['//evil.example/x', '/\\evil.example', 'https://evil.example/', 'org/x', '', 'javascript:alert(1)']) {
    assert.equal(localPath(bad), '/', bad)
  }
})
