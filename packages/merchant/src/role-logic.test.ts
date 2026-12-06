// A person's role in a store is the higher of their store-level and org-level roles. A store
// "member" row used to hide an org owner's role, taking away their manage rights in that store
// (owner's decision, 2026-12-04).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectiveRole } from './role-logic'

test('the higher of the two roles wins', () => {
    assert.equal(effectiveRole('member', 'owner'), 'owner')
    assert.equal(effectiveRole('member', 'admin'), 'admin')
    assert.equal(effectiveRole('owner', 'member'), 'owner')
    assert.equal(effectiveRole('admin', 'owner'), 'owner')
})

test('either role alone is used as is', () => {
    assert.equal(effectiveRole(null, 'admin'), 'admin')
    assert.equal(effectiveRole('member', null), 'member')
    assert.equal(effectiveRole(undefined, undefined), null)
})

test('an unknown role ranks below member, so it never beats a known one', () => {
    assert.equal(effectiveRole('viewer', 'member'), 'member')
    assert.equal(effectiveRole('viewer', null), 'viewer')
})
