import assert from 'node:assert/strict'
import { allowSignup, isJsonRequest, normaliseSignup, signupsCsv } from './signup-logic'

// Only a JSON body: a plain cross-site <form> (text/plain, urlencoded) cannot post sign-ups
assert.equal(isJsonRequest('application/json'), true)
assert.equal(isJsonRequest('application/json; charset=utf-8'), true)
for (const t of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', null]) assert.equal(isJsonRequest(t), false)

assert.equal(normaliseSignup('email', '  Wanjiku@Example.CO.KE '), 'wanjiku@example.co.ke')
assert.equal(normaliseSignup('email', 'not an email'), null)
assert.equal(normaliseSignup('email', 'a@b'), null)
assert.equal(normaliseSignup('email', `${'a'.repeat(250)}@b.co`), null, 'over 254')
assert.equal(normaliseSignup('email', 'a<b>@x.co'), null)
assert.equal(normaliseSignup('whatsapp', '0712 345 678'), '254712345678')
assert.equal(normaliseSignup('whatsapp', '+254 112 345 678'), '254112345678')
assert.equal(normaliseSignup('whatsapp', '+44 7700 900123'), '447700900123')
assert.equal(normaliseSignup('whatsapp', 'call me'), null)
assert.equal(normaliseSignup('sms', '0712345678'), null, 'unknown kind')
assert.equal(normaliseSignup('email', 42), null)

// CSV: quoted, and a value that a spreadsheet would run as a formula is defused
const csv = signupsCsv([
  { kind: 'email', value: 'a@b.co', created_at: '2026-12-09T09:00:00Z' },
  { kind: 'whatsapp', value: '=HYPERLINK("x")', created_at: '2026-12-09T10:00:00Z' },
])
assert.equal(csv, 'kind,contact,signed_up\r\n"email","a@b.co","2026-12-09T09:00:00Z"\r\n"whatsapp","\'=HYPERLINK(""x"")","2026-12-09T10:00:00Z"\r\n')
for (const lead of ['+', '-', '@']) assert.ok(signupsCsv([{ kind: 'k', value: `${lead}1`, created_at: '' }]).includes(`"'${lead}1"`))

// Rate limit: 5 per 10 minutes per store and address
const t0 = 1_000_000
for (let i = 0; i < 5; i++) assert.equal(allowSignup('s1', '1.1.1.1', t0 + i), true)
assert.equal(allowSignup('s1', '1.1.1.1', t0 + 10), false, 'the sixth is refused')
assert.equal(allowSignup('s2', '1.1.1.1', t0 + 10), true, 'another store has its own count')
assert.equal(allowSignup('s1', '2.2.2.2', t0 + 10), true, 'another address has its own count')
assert.equal(allowSignup('s1', '1.1.1.1', t0 + 10 * 60 * 1000 + 1), true, 'the window resets')
console.log('signup-logic.test.ts: all assertions passed')

// The section: posts to its own store, carries the fixed consent line, escapes the store name
import { renderPage } from './render-page'
for (const themeId of ['classic', 'studio']) {
  const ctx = { store: { id: 's', name: 'Mama <b>Duka</b>', slug: 'mama-duka', settings: { themeId } }, products: [], collections: [], featuredProducts: [] }
  const html = await renderPage([{ type: 'signup', settings: { heading: 'Join', layout: 'whatsapp' } }], ctx as never)
  assert.ok(html.includes('action="/api/store/mama-duka/signup"') && html.includes('data-kind="whatsapp"') && html.includes('type="tel"'))
  assert.ok(html.includes('By signing up you agree to hear from Mama &lt;b&gt;Duka&lt;/b&gt;. You can ask to be removed any time.'))
  assert.ok((await renderPage([{ type: 'signup', settings: { heading: 'Join', layout: 'nonsense' } }], ctx as never)).includes('type="email"'))
  assert.ok(!(await renderPage([{ type: 'signup', settings: { heading: '' } }], ctx as never)).includes('<form'), 'no heading: nothing')
}
console.log('signup section: all assertions passed')
