// The WhatsApp link belongs to the person, so every org member can reach it on Settings; only
// owners and admins see (and get passed) the org's own settings (owner's decision, 2026-12-04).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, 'page.tsx'), 'utf8')

test('any member gets the page; non-members get 404', () => {
    assert.match(src, /if \(!membership\) notFound\(\)/)
    assert.doesNotMatch(src, /if \(!canManage && !isOwner\) notFound\(\)/)
})

test('org settings render only for owners and admins', () => {
    assert.match(src, /\{canEditOrg && \(\s*<OrgSettingsClient/)
})

test('the WhatsApp panel renders for everyone on the page', () => {
    assert.match(src, /<WhatsAppPanel /)
    assert.doesNotMatch(src, /canEditOrg && \(\s*<WhatsAppPanel/)
})
