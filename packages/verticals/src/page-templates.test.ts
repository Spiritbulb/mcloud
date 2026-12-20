import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PAGE_TEMPLATES } from './page-templates'

test('the five page templates, in order', () => {
  assert.deepEqual(PAGE_TEMPLATES.map((t) => t.id), ['blank', 'about', 'contact', 'faq', 'landing'])
})

test('every template has a name, a title and at least one section', () => {
  for (const t of PAGE_TEMPLATES) {
    assert.ok(t.name && t.title && t.description, t.id)
    assert.ok(t.sections.length >= 1, t.id)
  }
})

test('Blank is a single Story section, so a new page is never empty', () => {
  assert.deepEqual(PAGE_TEMPLATES.find((t) => t.id === 'blank')!.sections.map((s) => s.type), ['story'])
})

test('Landing opens on a Promo banner', () => {
  assert.equal(PAGE_TEMPLATES.find((t) => t.id === 'landing')!.sections[0].type, 'promo')
})

test('no template uses the store-wide Hero or Gallery', () => {
  for (const t of PAGE_TEMPLATES) {
    for (const s of t.sections) assert.ok(s.type !== 'hero' && s.type !== 'gallery', `${t.id} uses ${s.type}`)
  }
})

test('no em dashes in template copy', () => {
  assert.ok(!JSON.stringify(PAGE_TEMPLATES).includes('\u2014'))
})
