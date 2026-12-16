import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FUNNEL_COLUMN_MAX, compactCount, funnelLayout, niceStep } from './funnel-chart-logic.ts'

const size = { width: 700, height: 300 }

test('nice steps are 1, 2 or 5 times a power of ten', () => {
    assert.equal(niceStep(0), 1)
    assert.equal(niceStep(3), 1)
    assert.equal(niceStep(37), 10)
    assert.equal(niceStep(70), 20)
    assert.equal(niceStep(1800), 500)
})

test('columns share one baseline and scale to the axis', () => {
    const l = funnelLayout([{ value: 40 }, { value: 20 }, { value: 0 }], size)
    assert.equal(l.bands.length, 3)
    for (const b of l.bands) assert.equal(b.top + b.height, l.plot.bottom)
    assert.ok(l.bands[0].height > l.bands[1].height)
    assert.equal(l.bands[2].height, 0)
    // The axis tops out at a tick at or above the max.
    const last = l.ticks[l.ticks.length - 1]
    assert.ok(last.value >= 40)
    assert.equal(l.ticks[0].value, 0)
    assert.equal(l.ticks[0].y, l.plot.bottom)
})

test('columns stay thin, centred in their slot', () => {
    const l = funnelLayout([{ value: 5 }, { value: 3 }], size)
    for (const b of l.bands) {
        assert.ok(b.colWidth <= FUNNEL_COLUMN_MAX)
        assert.ok(Math.abs(b.colX - b.x - (b.width - b.colWidth) / 2) < 1e-9)
    }
})

test('links join measured neighbours and carry how many were lost', () => {
    const l = funnelLayout([{ value: null }, { value: 10 }, { value: 6 }, { value: 8 }], size)
    assert.deepEqual(l.links.map((k) => [k.from, k.to, k.lost]), [[1, 2, 4], [2, 3, 0]])
})

test('an unmeasured step draws no column', () => {
    const l = funnelLayout([{ value: null }, { value: 3 }], size)
    assert.equal(l.bands[0].height, 0)
})

test('all zero still gives a usable axis', () => {
    const l = funnelLayout([{ value: 0 }, { value: 0 }], size)
    assert.deepEqual(l.ticks.map((t) => t.value), [0, 1])
})

test('axis labels are in full under 10,000 and compact above', () => {
    assert.equal(compactCount(9500), '9,500')
    assert.equal(compactCount(12_400), '12K')
    assert.equal(compactCount(1_250_000), '1.3M')
})
