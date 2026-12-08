import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LETTERS, REACH_LOADER_DURATION, WORDMARK_GOLD, mixColor, reachFrame, reachLoaderEngine } from './loader-logic.ts'

const near = (a: number, b: number, msg: string, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`)
const tx = (transform: string) => Number(/translate\(([-\d.]+),/.exec(transform)?.[1])
const byId = (f: ReturnType<typeof reachFrame>, id: string) => f.letters[LETTERS.findIndex(l => l.id === id)]

test('the last frame is the wordmark exactly', () => {
    const f = reachFrame(REACH_LOADER_DURATION)
    near(f.bottomBar.x, 56, 'lower bar x'); near(f.bottomBar.y, 605, 'lower bar y')
    near(f.bottomBar.w, 1187, 'lower bar width'); near(f.bottomBar.h, 58, 'lower bar height')
    near(f.topBar.x, 1243, 'upper bar x'); near(f.topBar.y, 104, 'upper bar y')
    near(f.topBar.w, 833, 'upper bar width'); near(f.topBar.h, 58, 'upper bar height')
    assert.equal(f.gold, WORDMARK_GOLD)
    assert.equal(f.markR.opacity, 0)
    assert.equal(f.wordR.opacity, 1)
    assert.match(f.wordR.transform, /^translate\(57,111\) scale\(1,1\)/)
    for (const id of ['E3', 'A2']) {
        assert.equal(byId(f, id).opacity, 1, `${id} shows`)
        assert.equal(byId(f, id).transform, 'translate(0,0)', `${id} in place`)
    }
    for (const id of ['E1', 'E2', 'A1']) assert.equal(byId(f, id).opacity, 0, `${id} merged away`)
    for (const c of f.ch) assert.deepEqual(c, { transform: 'translate(0,0)', opacity: 1 })
    assert.equal(f.shine.opacity, 0)
})

test('it opens on the mark: the R between two short bars, no letters yet', () => {
    const f = reachFrame(0.38)
    assert.equal(f.markR.opacity, 1)
    assert.ok(f.bottomBar.w < 500 && f.topBar.w < 500)
    assert.ok(f.letters.every(l => l.opacity === 0))
    assert.ok(f.ch.every(c => c.opacity === 0))
})

test('REEEAA and CH are all out before the compress starts', () => {
    const f = reachFrame(0.9)
    assert.ok(f.letters.every(l => l.opacity === 1))
    assert.ok(f.ch.every(c => c.opacity === 1))
})

test('the stretch never bounces back before the compress: the lower bar only moves left until it snaps', () => {
    let prev = Infinity
    for (let t = 0.52; t <= 0.92; t += 0.005) {
        const x = reachFrame(t).bottomBar.x
        assert.ok(x <= prev + 1e-6, `moved right at ${t.toFixed(3)} s`)
        prev = x
    }
})

test('the snaps go A, a beat, then E, E', () => {
    const afterA = reachFrame(1.25)
    assert.equal(byId(afterA, 'A1').opacity, 0, 'the A has gone')
    assert.equal(byId(afterA, 'E2').opacity, 1, 'both spare Es are still there')
    assert.equal(byId(afterA, 'E1').opacity, 1)
    const beat = [reachFrame(1.22).bottomBar.x, reachFrame(1.32).bottomBar.x]
    near(beat[0], beat[1], 'the bar holds still between the A and the Es', 2)
    const afterE = reachFrame(1.5)
    assert.equal(byId(afterE, 'E2').opacity, 0)
    assert.equal(byId(afterE, 'E1').opacity, 1, 'the second E is still on its way')
    assert.equal(byId(reachFrame(1.62), 'E1').opacity, 0)
})

test('letters merge only where their twin already stands', () => {
    const f = reachFrame(1.25)
    near(tx(byId(f, 'A1').transform), tx(byId(f, 'A2').transform), 'A onto A', 1)
    const g = reachFrame(1.5)
    near(tx(byId(g, 'E2').transform), tx(byId(g, 'E3').transform), 'E onto E', 1)
})

test('the shine runs after everything has landed and warms the gold on its way', () => {
    assert.equal(reachFrame(1.6).shine.opacity, 0)
    const mid = reachFrame(2.2)
    assert.equal(mid.shine.opacity, 1)
    assert.notEqual(mid.gold, WORDMARK_GOLD)
})

test('time outside the loop is clamped', () => {
    assert.deepEqual(reachFrame(99), reachFrame(REACH_LOADER_DURATION))
    assert.deepEqual(reachFrame(-1), reachFrame(0))
})

test('mixColor blends hex colours', () => {
    assert.equal(mixColor('#000000', '#FFFFFF', 0), '#000000')
    assert.equal(mixColor('#000000', '#FFFFFF', 1), '#FFFFFF')
    assert.equal(mixColor('#000000', '#FFFFFF', 0.5), '#808080')
})

test('the engine runs from its own source text, as the inline script that starts it on a cold load does', () => {
    const rebuilt = new Function(`return (${reachLoaderEngine.toString()})()`)() as ReturnType<typeof reachLoaderEngine>
    for (const t of [0, 0.4, 0.7, 0.95, 1.25, 1.5, 2.2, REACH_LOADER_DURATION]) {
        assert.deepEqual(rebuilt.reachFrame(t, 2.4), reachFrame(t), `frame at ${t} s`)
    }
})
