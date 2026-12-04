// Reach money controls (owner's decision, 2026-12-04): only the store owner may change where Reach
// sends a store's money, the owner is told when it changes, and the change is audited. Releasing
// escrow (marking delivered) is audited and the owner is told when someone else did it. A store
// sent back for review alerts the admins through one shared function.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const read = (p: string) => readFileSync(path.join(import.meta.dirname, '..', '..', p), 'utf8')

for (const f of ['app/api/mobile/reach/vendor/store/route.ts', 'lib/reach/vendor-stores.ts']) {
    test(`${f} lets only the owner change the payout phone, and reports changes`, () => {
        const src = read(f)
        assert.match(src, /canChangePayoutPhone: [\w.]*role === 'owner'/)
        assert.match(src, /payoutPhoneChanged/)
        assert.match(src, /noticePayoutPhoneChanged\(/)
        assert.match(src, /sentForReview/)
        assert.match(src, /notifyAdminsOfRequest\(/)
    })
}

test('the payout phone notice is audited', () => {
    const src = read('lib/reach/notify.ts')
    const fn = src.slice(src.indexOf('export async function noticePayoutPhoneChanged'))
    assert.match(fn.slice(0, 1500), /recordAudit\(/)
})

test('marking delivered is audited and tells the owner', () => {
    assert.match(read('app/api/mobile/reach/vendor/orders/[orderId]/route.ts'), /noticeDeliveryReleased\(/)
    const src = read('lib/reach/notify.ts')
    const fn = src.slice(src.indexOf('export async function noticeDeliveryReleased'))
    assert.match(fn.slice(0, 900), /recordAudit\(/)
})

test('there is one admin alert for listing requests', () => {
    assert.doesNotMatch(read('lib/reach/vendor-stores.ts'), /function notifyReachAdmins/)
})
