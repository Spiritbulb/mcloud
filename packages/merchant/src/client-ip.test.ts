import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientIp, forwardedIp } from './client-ip.ts'

const h = (o: Record<string, string>) => new Headers(o)

test('first hop of x-forwarded-for wins', () => {
    assert.equal(clientIp(h({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8', 'x-real-ip': '9.9.9.9' })), '1.2.3.4')
})

test('falls back to x-real-ip, then unknown', () => {
    assert.equal(clientIp(h({ 'x-real-ip': '9.9.9.9' })), '9.9.9.9')
    assert.equal(clientIp(h({})), 'unknown')
    assert.equal(forwardedIp(h({ 'x-forwarded-for': ' ' })), null)
})
