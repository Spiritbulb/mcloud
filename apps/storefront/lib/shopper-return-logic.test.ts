import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideReturn, parseReturn } from './shopper-return-logic'

const platformOrigin = 'https://app.mcloud.co.ke'
const live = { platformOrigin, allowCustomDomains: true, bound: true }
const staging = { platformOrigin, allowCustomDomains: false, bound: true }

test('a platform-host return URL stays as it is, with no handoff', () => {
    const url = parseReturn('https://app.mcloud.co.ke/store/spiritb/checkout?x=1')
    assert.deepEqual(decideReturn(url, { ...live, domainSlug: null }), {
        url: 'https://app.mcloud.co.ke/store/spiritb/checkout?x=1',
        handoffHost: null,
    })
})

test('a store custom domain hands off to that host, keeping path and query', () => {
    const url = parseReturn('https://shop.example.com/checkout?x=1')
    assert.deepEqual(decideReturn(url, { ...live, domainSlug: 'spiritb' }), {
        url: 'https://shop.example.com/checkout?x=1',
        handoffHost: 'shop.example.com',
    })
})

test('a custom domain sign-in not bound to the browser falls back to the platform host', () => {
    const url = parseReturn('https://shop.example.com/checkout?x=1')
    assert.deepEqual(decideReturn(url, { ...live, bound: false, domainSlug: 'spiritb' }), {
        url: 'https://app.mcloud.co.ke/',
        handoffHost: null,
    })
})

test('on staging a custom domain return maps onto the platform store path', () => {
    const url = parseReturn('https://shop.example.com/checkout?x=1')
    assert.deepEqual(decideReturn(url, { ...staging, domainSlug: 'spiritb' }), {
        url: 'https://app.mcloud.co.ke/store/spiritb/checkout?x=1',
        handoffHost: null,
    })
})

test('on staging a custom domain root maps onto the bare store path', () => {
    const url = parseReturn('https://shop.example.com/')
    assert.deepEqual(decideReturn(url, { ...staging, domainSlug: 'spiritb' }), {
        url: 'https://app.mcloud.co.ke/store/spiritb',
        handoffHost: null,
    })
})

test('a plain-http custom domain falls back to the platform host', () => {
    const url = parseReturn('http://shop.example.com/')
    assert.deepEqual(decideReturn(url, { ...live, domainSlug: 'spiritb' }), {
        url: 'https://app.mcloud.co.ke/',
        handoffHost: null,
    })
})

test('an unknown domain falls back to the platform host', () => {
    const url = parseReturn('https://evil.example/')
    assert.deepEqual(decideReturn(url, { ...live, domainSlug: null }), {
        url: 'https://app.mcloud.co.ke/',
        handoffHost: null,
    })
})

test('no return URL goes to the platform host', () => {
    assert.deepEqual(decideReturn(null, { ...live, domainSlug: null }), {
        url: 'https://app.mcloud.co.ke/',
        handoffHost: null,
    })
})

test('parseReturn accepts only absolute http(s) URLs', () => {
    assert.equal(parseReturn('javascript:alert(1)'), null)
    assert.equal(parseReturn('//evil.example'), null)
    assert.equal(parseReturn('/checkout'), null)
    assert.equal(parseReturn(null), null)
    assert.equal(parseReturn(''), null)
    assert.equal(parseReturn('https://shop.example.com/checkout')?.host, 'shop.example.com')
})
