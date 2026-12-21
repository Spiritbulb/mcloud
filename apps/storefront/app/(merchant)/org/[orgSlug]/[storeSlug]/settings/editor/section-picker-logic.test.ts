import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SECTION_REGISTRY } from '@/lib/sections'
import { PICKER_GROUPS, pickerGroups } from './section-picker-logic.ts'

const all = Object.entries(SECTION_REGISTRY).map(([type, d]) => ({ type, label: d.label, description: d.description }))

test('every section is in exactly one purpose group', () => {
    const listed = PICKER_GROUPS.flatMap((g) => g.types)
    assert.equal(new Set(listed).size, listed.length, 'a type is listed twice')
    for (const { type } of all) assert.ok(listed.includes(type), `${type} is in no group`)
    for (const t of listed) assert.ok(t in SECTION_REGISTRY, `${t} is not a section`)
})

test('without a search, every choice shows once, in group order', () => {
    const groups = pickerGroups(all)
    assert.deepEqual(groups.map((g) => g.id), ['sell', 'story', 'trust', 'contact'])
    assert.equal(groups.flatMap((g) => g.choices).length, all.length)
    assert.equal(groups[0].choices[0].type, 'featured')
})

test('a type no group lists still shows, under More', () => {
    const groups = pickerGroups([...all, { type: 'newthing', label: 'New thing' }])
    assert.equal(groups.at(-1)?.id, 'more')
    assert.deepEqual(groups.at(-1)?.choices.map((c) => c.type), ['newthing'])
})

test('search matches names, descriptions and related words, ignoring case and punctuation', () => {
    const types = (q: string) => pickerGroups(all, q).flatMap((g) => g.choices.map((c) => c.type))
    assert.deepEqual(types('FAQ'), ['faq'])
    assert.ok(types('reviews').includes('testimonials'))
    assert.ok(types('whatsapp').includes('contact'))
    assert.ok(types('e-mail').includes('signup'))
    assert.deepEqual(types('map'), ['location'])
    assert.deepEqual(types('zzz nothing'), [])
    // Every word must match.
    assert.ok(!types('youtube map').length)
})

test('groups left empty by a search are dropped', () => {
    const groups = pickerGroups(all, 'map')
    assert.deepEqual(groups.map((g) => g.id), ['contact'])
})
