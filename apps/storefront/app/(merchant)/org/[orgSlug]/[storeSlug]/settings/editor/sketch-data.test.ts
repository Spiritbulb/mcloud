import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SECTION_REGISTRY } from '@/lib/sections'
import { PAGE_TEMPLATES } from '@mcloud/verticals'
import { FALLBACK_SKETCH, LAYOUT_SKETCHES, SKETCH_H, SKETCH_W, hasSketch, sketchFor, type Sketch } from './sketch-data.ts'

type Field = { id: string; default?: unknown; options?: { value: string }[] }
const layoutOf = (type: string) => ((SECTION_REGISTRY as Record<string, { schema?: readonly Field[] }>)[type].schema ?? []).find((f) => f.id === 'layout')

test('every section a merchant can add has a drawing', () => {
    for (const type of Object.keys(SECTION_REGISTRY)) {
        assert.ok(hasSketch(type), `${type} has no sketch`)
        assert.notEqual(sketchFor(type), FALLBACK_SKETCH, type)
    }
})

test('every layout option has its own drawing, and no drawing is for a layout that does not exist', () => {
    for (const type of Object.keys(SECTION_REGISTRY)) {
        const field = layoutOf(type)
        const options = (field?.options ?? []).map((o) => o.value)
        for (const value of options) assert.ok(hasSketch(type, value), `${type} / ${value} has no sketch`)
        assert.deepEqual(Object.keys(LAYOUT_SKETCHES[type] ?? {}).sort(), [...options].sort(), `${type}: sketches and layout options differ`)
    }
})

test('a section shows its default layout when none is picked', () => {
    for (const type of Object.keys(LAYOUT_SKETCHES)) {
        const def = String(layoutOf(type)?.default)
        assert.equal(sketchFor(type), LAYOUT_SKETCHES[type][def], `${type} should start on ${def}`)
    }
    assert.equal(sketchFor('hero', 'nope', 'split'), LAYOUT_SKETCHES.hero.split)
    assert.equal(sketchFor('retired-type'), FALLBACK_SKETCH)
})

test('every page template is made of sections that have drawings', () => {
    for (const t of PAGE_TEMPLATES) for (const s of t.sections) assert.ok(hasSketch(s.type), `${t.id}: ${s.type}`)
})

test('every shape is drawable and at least partly on the canvas', () => {
    const all: [string, Sketch][] = [
        ...Object.keys(SECTION_REGISTRY).map((t) => [t, sketchFor(t)] as [string, Sketch]),
        ...Object.entries(LAYOUT_SKETCHES).flatMap(([t, ls]) => Object.entries(ls).map(([l, s]) => [`${t}/${l}`, s] as [string, Sketch])),
    ]
    for (const [name, sketch] of all) {
        assert.ok(sketch.length > 0, `${name} is empty`)
        for (const s of sketch) {
            if (s.kind === 'rect') {
                assert.ok([s.x, s.y, s.w, s.h, s.rx].every(Number.isFinite) && s.w > 0 && s.h > 0, `${name}: bad rect`)
                assert.ok(s.x < SKETCH_W && s.x + s.w > 0 && s.y < SKETCH_H && s.y + s.h > 0, `${name}: rect off the canvas`)
            } else if (s.kind === 'circle') {
                assert.ok([s.cx, s.cy, s.r].every(Number.isFinite) && s.r > 0, `${name}: bad circle`)
            } else {
                assert.match(s.points, /^[\d.,\s-]+$/, `${name}: bad polygon`)
            }
        }
    }
})
