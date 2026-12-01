import assert from 'node:assert/strict'
import { validateReachProfile } from './profile-logic'

const prefix = 'https://qmezqxlplerfomggocfa.supabase.co/storage/v1/object/public/avatars/'

assert.deepEqual(validateReachProfile({ name: '  Wanjiku  ' }, prefix), { ok: true, name: 'Wanjiku' })
assert.deepEqual(validateReachProfile({ name: '' }, prefix), { ok: true, name: null })
assert.deepEqual(validateReachProfile({ name: '   ' }, prefix), { ok: true, name: null })
assert.equal(validateReachProfile({ name: 'x'.repeat(61) }, prefix).ok, false)
assert.equal(validateReachProfile({ name: 'x'.repeat(60) }, prefix).ok, true)
assert.equal(validateReachProfile({ name: 5 }, prefix).ok, false)
assert.equal(validateReachProfile({ marketingOptOut: 'yes' }, prefix).ok, false)
assert.deepEqual(validateReachProfile({ marketingOptOut: true }, prefix), { ok: true, marketingOptOut: true })
assert.equal(validateReachProfile({ avatarUrl: 'https://evil.example/a.png' }, prefix).ok, false)
assert.equal(validateReachProfile({ avatarUrl: 5 }, prefix).ok, false)
const good = `${prefix}reach/u1/avatar-1.png`
assert.deepEqual(validateReachProfile({ avatarUrl: good }, prefix), { ok: true, avatarUrl: good })
assert.deepEqual(validateReachProfile({ avatarUrl: null }, prefix), { ok: true, avatarUrl: null })
assert.equal(validateReachProfile(null, prefix).ok, false)
assert.equal(validateReachProfile('x', prefix).ok, false)
assert.deepEqual(validateReachProfile({}, prefix), { ok: true })

console.log('profile-logic: passed')

// Several prefixes: the old Supabase bucket and the caller's own B2 folder; empty ones never match
const mine = 'https://app.mcloud.co.ke/api/media/avatars/uuser_1/'
assert.deepEqual(validateReachProfile({ avatarUrl: `${mine}a.jpg` }, [prefix, mine]), { ok: true, avatarUrl: `${mine}a.jpg` })
assert.equal(validateReachProfile({ avatarUrl: 'https://app.mcloud.co.ke/api/media/avatars/uuser_2/a.jpg' }, [prefix, mine]).ok, false)
assert.equal(validateReachProfile({ avatarUrl: 'https://x/a.jpg' }, ['', '']).ok, false)
