import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limitMessage } from '@mcloud/merchant/plans'
import type { PlanRegistry } from '@/lib/section-plans'
import { planPagesSave, type PageWrite, type PagesChanges, type StoredPage } from './pages-save-logic.ts'

const registry: PlanRegistry = {
  hero: { label: 'Hero', schema: [] },
  story: { label: 'Our story', schema: [] },
  faq: { label: 'FAQ', schema: [] },
  'shop-look': { label: 'Shop the look', plan: 'pro', schema: [] },
}
const knownTypes = Object.keys(registry)

const HOME_ID = '00000000-0000-4000-8000-000000000001'
const ABOUT_ID = '00000000-0000-4000-8000-000000000002'
const CONTACT_ID = '00000000-0000-4000-8000-000000000003'
const NEW_ID = '00000000-0000-4000-8000-0000000000aa'

function page(id: string, slug: string, position: number, over: Partial<PageWrite> = {}): PageWrite {
  return {
    id, slug, title: slug || 'Home', position,
    isPublished: true, showInNav: true,
    sections: [{ type: slug ? 'story' : 'hero' }],
    ...over,
  }
}
const home = page(HOME_ID, '', 0)
const about = page(ABOUT_ID, 'about', 1)
const contact = page(CONTACT_ID, 'contact', 2)

function run(stored: StoredPage[], changes: PagesChanges, plan: 'free' | 'hobby' | 'pro' = 'hobby') {
  return planPagesSave({ stored, changes, plan, registry, knownTypes })
}
function ok(r: ReturnType<typeof run>) {
  assert.equal(r.error, null, `expected OK, got ${r.error}`)
  return r as Extract<typeof r, { error: null }>
}

test('updates an existing page', () => {
  const r = ok(run([home, about], { upserts: [{ ...about, title: 'About us' }], deletes: [] }))
  assert.deepEqual(r.updates.map((p) => p.title), ['About us'])
  assert.deepEqual(r.inserts, [])
})

test('inserts a new page with a fresh uuid', () => {
  const r = ok(run([home], { upserts: [page(NEW_ID, 'faq', 1, { isPublished: false, showInNav: false })], deletes: [] }))
  assert.deepEqual(r.inserts.map((p) => p.id), [NEW_ID])
})

test('refuses an id that is not a uuid', () => {
  assert.ok(run([home], { upserts: [page('new:1', 'faq', 1)], deletes: [] }).error)
})

test('refuses deleting Home', () => {
  assert.ok(run([home, about], { upserts: [], deletes: [HOME_ID] }).error)
})

test('refuses re-slugging Home', () => {
  assert.ok(run([home], { upserts: [{ ...home, slug: 'start' }], deletes: [] }).error)
})

test('refuses unpublishing or hiding Home', () => {
  assert.ok(run([home], { upserts: [{ ...home, isPublished: false }], deletes: [] }).error)
  assert.ok(run([home], { upserts: [{ ...home, showInNav: false }], deletes: [] }).error)
})

test('refuses Home off position 0', () => {
  assert.ok(run([home, about], { upserts: [{ ...home, position: 1 }, { ...about, position: 0 }], deletes: [] }).error)
})

test('refuses a second Home', () => {
  assert.ok(run([home], { upserts: [page(NEW_ID, '', 1)], deletes: [] }).error)
})

test('refuses a bad slug', () => {
  assert.ok(run([home, about], { upserts: [{ ...about, slug: 'About Us' }], deletes: [] }).error)
})

test('refuses a duplicate slug', () => {
  assert.ok(run([home, about], { upserts: [page(NEW_ID, 'about', 2)], deletes: [] }).error)
})

test('a new page may take the address of a page deleted in the same save', () => {
  const r = ok(run([home, about], { upserts: [page(NEW_ID, 'about', 1)], deletes: [ABOUT_ID] }))
  assert.deepEqual(r.deletes, [ABOUT_ID])
  assert.deepEqual(r.inserts.map((p) => p.id), [NEW_ID])
})

test('swapped slugs are refused', () => {
  const r = run([home, about, contact], {
    upserts: [{ ...about, slug: 'contact' }, { ...contact, slug: 'about' }],
    deletes: [],
  })
  assert.equal(r.error, 'Two pages swapped addresses. Change one, save, then change the other.')
})

test('refuses an empty page', () => {
  assert.equal(run([home, about], { upserts: [{ ...about, sections: [] }], deletes: [] }).error, 'A page needs at least one section.')
})

test('refuses an unknown section type', () => {
  assert.ok(run([home, about], { upserts: [{ ...about, sections: [{ type: 'evil' }] }], deletes: [] }).error)
})

test('keeps a retired type that page already had', () => {
  const old = { ...about, sections: [{ type: 'retired' }] }
  ok(run([home, old], { upserts: [{ ...old, title: 'Renamed' }], deletes: [] }))
})

test('delete ignores ids not in stored', () => {
  const r = ok(run([home, about], { upserts: [], deletes: [NEW_ID, ABOUT_ID] }))
  assert.deepEqual(r.deletes, [ABOUT_ID])
})

test('upserting an id that is not this store’s page inserts it, never touches another row', () => {
  // A foreign id is indistinguishable from a new one here; the insert carries this store's id
  // and the primary key refuses a clash, so another store's row is never changed.
  const r = ok(run([home], { upserts: [page(NEW_ID, 'faq', 1)], deletes: [] }))
  assert.deepEqual(r.updates, [])
})

test('Free: adding a 4th page is refused', () => {
  const r = run([home, about, contact], { upserts: [page(NEW_ID, 'faq', 3)], deletes: [] }, 'free')
  assert.deepEqual(r, { error: limitMessage('free', 'pages', 3), needsPlan: true })
})

const five = [home, about, contact, page('00000000-0000-4000-8000-000000000004', 'four', 3), page('00000000-0000-4000-8000-000000000005', 'five', 4)]

test('Free: a downgraded store with 5 pages may edit them all', () => {
  ok(run(five, { upserts: five.map((p) => ({ ...p, title: `${p.title}!` })), deletes: [] }, 'free'))
})

test('Free: a downgraded store may delete one and add one', () => {
  ok(run(five, { upserts: [page(NEW_ID, 'six', 4)], deletes: [five[4].id] }, 'free'))
})

test('Free: a downgraded store may not grow', () => {
  const r = run(five, { upserts: [page(NEW_ID, 'six', 5)], deletes: [] }, 'free')
  assert.equal(r.error, limitMessage('free', 'pages', 3))
})

test('Pro: no page limit', () => {
  const many = [home, ...Array.from({ length: 49 }, (_, i) => page(`00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`, `p${i}`, i + 1))]
  ok(run([home], { upserts: many.slice(1), deletes: [] }, 'pro'))
})

test('moving a paid section between pages is not new', () => {
  const look = { type: 'shop-look' }
  const stored = [{ ...home, sections: [{ type: 'hero' }, look] }, about]
  ok(run(stored, { upserts: [{ ...stored[0], sections: [{ type: 'hero' }] }, { ...about, sections: [{ type: 'story' }, look] }], deletes: [] }, 'free'))
})

test('duplicating a page that holds a paid section is new', () => {
  const look = { type: 'shop-look' }
  const stored = [home, { ...about, sections: [look] }]
  const r = run(stored, { upserts: [page(NEW_ID, 'about-copy', 2, { sections: [look] })], deletes: [] }, 'free')
  assert.equal(r.error && 'needsPlan' in r ? r.needsPlan : false, true)
})

test('refuses a blank title', () => {
  assert.ok(run([home, about], { upserts: [{ ...about, title: '   ' }], deletes: [] }).error)
})

// ── Final review fixes ──

test('refuses non-boolean flags and a bad position', () => {
  assert.ok(run([home, about], { upserts: [{ ...about, isPublished: 'yes' as unknown as boolean }], deletes: [] }).error)
  assert.ok(run([home, about], { upserts: [{ ...about, showInNav: 1 as unknown as boolean }], deletes: [] }).error)
  assert.ok(run([home, about], { upserts: [{ ...about, position: 1.5 }], deletes: [] }).error)
  assert.ok(run([home, about], { upserts: [{ ...about, position: -1 }], deletes: [] }).error)
})

test('refuses a new page whose id already belongs to another store', () => {
  const r = planPagesSave({ stored: [home], changes: { upserts: [page(NEW_ID, 'faq', 1)], deletes: [] }, plan: 'hobby', registry, knownTypes, foreignIds: [NEW_ID] })
  assert.ok(r.error)
})

test('an odd stored page the save does not touch does not block the save', () => {
  const legacy = page('00000000-0000-4000-8000-000000000009', 'Old_Page', 0, { sections: [] })
  ok(run([home, legacy], { upserts: [{ ...home, title: 'Start' }], deletes: [] }))
})

test('a page the save does touch still follows every rule', () => {
  const legacy = page('00000000-0000-4000-8000-000000000009', 'Old_Page', 0, { sections: [] })
  assert.ok(run([home, legacy], { upserts: [{ ...legacy, title: 'Renamed' }], deletes: [] }).error)
})
