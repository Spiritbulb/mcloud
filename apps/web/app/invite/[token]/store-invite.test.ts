// A store invite link is bound to the address it was sent to, like an org invite, and is claimed
// atomically before the membership is written. Before, any signed-in account holding a forwarded
// link joined the store, and a double click could insert twice (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, 'page.tsx'), 'utf8')

test('the signed-in account must be the invited address', () => {
    assert.match(src, /checkAccept\(invite, session\.user\.email\)/)
})

test('the invite is claimed conditionally before the membership insert', () => {
    const claim = src.search(/\.update\(\{ accepted_at: new Date\(\)\.toISOString\(\) \}\)[\s\S]*?\.is\('accepted_at', null\)/)
    const insert = src.indexOf(".from('store_members')\n            .insert(")
    assert.ok(claim !== -1, 'expected a conditional claim')
    assert.ok(insert !== -1 && claim < insert, 'claim must come before the insert')
})

test('a failed insert gives the invite back', () => {
    assert.match(src, /update\(\{ accepted_at: null \}\)/)
})
