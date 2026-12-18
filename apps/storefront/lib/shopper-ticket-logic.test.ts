import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { TICKET_TTL_MS, bindHash, bindMatches, ticketHash, ticketUsable } from './shopper-ticket-logic'

const expiresMs = Date.parse('2026-12-18T10:00:00.000Z')
const row = {
    origin: 'https://app.mcloud.co.ke',
    return_url: 'https://shop.example.com/checkout?x=1',
    expires_at: new Date(expiresMs).toISOString(),
}
const ctx = { origin: 'https://app.mcloud.co.ke', host: 'shop.example.com', nowMs: expiresMs - 1 }

test('tickets live 60 seconds', () => {
    assert.equal(TICKET_TTL_MS, 60_000)
})

test('usable just before expiry on the right host, made by this platform origin', () => {
    assert.equal(ticketUsable(row, ctx), true)
})

test('not usable at expiry', () => {
    assert.equal(ticketUsable(row, { ...ctx, nowMs: expiresMs }), false)
})

test('not usable when made by another platform origin (staging)', () => {
    assert.equal(ticketUsable(row, { ...ctx, origin: 'https://staging.mcloud.co.ke' }), false)
})

test('not usable on a host other than its return URL', () => {
    assert.equal(ticketUsable(row, { ...ctx, host: 'other.example.com' }), false)
})

test('not usable with an unparseable return URL or expiry', () => {
    assert.equal(ticketUsable({ ...row, return_url: 'nope' }, ctx), false)
    assert.equal(ticketUsable({ ...row, expires_at: 'nope' }, ctx), false)
})

test('ticketHash is deterministic and is not the token', () => {
    assert.equal(ticketHash('abc'), ticketHash('abc'))
    assert.notEqual(ticketHash('abc'), 'abc')
    assert.notEqual(ticketHash('abc'), ticketHash('abd'))
    assert.match(ticketHash('abc'), /^[0-9a-f]{64}$/)
})

test('bind: redeems only for the browser whose cookie hashes to the stored bind', () => {
    const stored = bindHash('browser-cookie')
    assert.match(stored, /^[0-9a-f]{64}$/)
    assert.equal(bindMatches('browser-cookie', stored), true)
    assert.equal(bindMatches(undefined, stored), false)
    assert.equal(bindMatches('', stored), false)
    assert.equal(bindMatches('another-browser', stored), false)
    assert.equal(bindMatches('browser-cookie', ''), false)
    assert.equal(bindMatches('browser-cookie', 'zz'.repeat(32)), false)
})

const src = readFileSync(path.join(import.meta.dirname, 'shopper-ticket.ts'), 'utf8')

function fnBody(name: string): string {
    const start = src.indexOf(`export async function ${name}(`)
    assert.ok(start >= 0, `${name} not found`)
    const next = src.indexOf('\nexport ', start + 1)
    return src.slice(start, next < 0 ? undefined : next)
}

test('redeemTicket deletes the row in one step and never updates it', () => {
    const body = fnBody('redeemTicket')
    assert.match(body, /\.delete\(\)/)
    assert.match(body, /\.eq\('token_hash'/)
    assert.doesNotMatch(body, /\.update\(/)
    assert.doesNotMatch(src, /\.update\(/)
})

test('createTicket stores the hash, never the raw token', () => {
    const body = fnBody('createTicket')
    assert.match(body, /token_hash: ticketHash\(/)
})

test('redeemTicket checks the browser binding', () => {
    const body = fnBody('redeemTicket')
    assert.match(body, /bindMatches\(/)
    assert.match(fnBody('createTicket'), /bind_hash:/)
})
