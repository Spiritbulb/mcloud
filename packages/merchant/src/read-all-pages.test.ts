import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readAllPages } from './read-all-pages'

const source = Array.from({ length: 25 }, (_, i) => i)
const pager = (calls: Array<[number, number]>) => async (from: number, to: number) => {
    calls.push([from, to])
    return { data: source.slice(from, to + 1), error: null }
}

test('reads every page until a short one', async () => {
    const calls: Array<[number, number]> = []
    const r = await readAllPages(pager(calls), 10)
    assert.deepEqual(r.data, source)
    assert.deepEqual(calls, [[0, 9], [10, 19], [20, 29]])
})

test('an exact multiple ends with one empty page', async () => {
    const calls: Array<[number, number]> = []
    const r = await readAllPages(async (from, to) => { calls.push([from, to]); return { data: source.slice(0, 20).slice(from, to + 1), error: null } }, 10)
    assert.equal(r.data.length, 20)
    assert.equal(calls.length, 3)
})

test('an error stops and is reported', async () => {
    const r = await readAllPages(async (from) => (from === 0 ? { data: [1, 2], error: null } : { data: null, error: 'boom' }), 2)
    assert.deepEqual(r, { data: [1, 2], error: 'boom', capped: false })
})

test('maxRows stops early and says it was capped', async () => {
    const calls: Array<[number, number]> = []
    const r = await readAllPages(pager(calls), 10, 15)
    assert.equal(r.data.length, 15)
    assert.equal(r.capped, true)
    assert.equal(calls.length, 2)
})
