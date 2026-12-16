import assert from 'node:assert/strict'
import { webUrl } from './host'
import { reachLinks } from './reach-links'

const l = reachLinks('acme')
assert.equal(l.org, webUrl('/org/acme'))
assert.equal(l.allStores, webUrl('/org/acme/stores'))
assert.equal(l.billing, webUrl('/org/acme/billing'))
assert.equal(l.signIn, webUrl('/auth/login'))
assert.equal(l.signOut, webUrl('/auth/logout'))
assert.equal(l.docs, 'https://mcloud.co.ke/docs')
assert.equal(l.changelog, 'https://mcloud.co.ke/changelog')
assert.equal(l.status, 'https://status.mcloud.co.ke')
assert.equal(l.support, 'https://mcloud.co.ke/support')
assert.equal(l.contact, 'https://mcloud.co.ke/contact')
assert.equal(l.reachApp, 'https://play.google.com/store/apps/details?id=app.spiritb.reach')
assert.equal(reachLinks('a b').billing, webUrl('/org/a%20b/billing'), 'org slug is encoded')
assert.equal(reachLinks('acme', 'munch-hub').billing, webUrl('/org/acme/billing?store=munch-hub'), 'billing names the store')
assert.equal(reachLinks('acme', 'a&b').billing, webUrl('/org/acme/billing?store=a%26b'), 'store slug is encoded')
assert.equal(reachLinks('acme', 'munch-hub').org, webUrl('/org/acme'), 'only billing takes the store')

console.log('reach-links.test.ts OK')
