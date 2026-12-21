import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPageOp, currentPageAfter, editorPagesFrom, menuMoveTo, pageFromTemplate, type EditorPage } from './page-ops.ts'

const p = (id: string, slug: string, over: Partial<EditorPage> = {}): EditorPage => ({
    id, slug, title: slug ? slug[0].toUpperCase() + slug.slice(1) : 'Home',
    isPublished: true, showInNav: true, sections: [{ type: slug ? 'story' : 'hero', settings: { heading: 'H' } }],
    ...over,
})
const pages = [p('h', ''), p('a', 'about'), p('c', 'contact')]
const ids = (ps: EditorPage[]) => ps.map((x) => x.id)

test('add appends the page', () => {
    assert.deepEqual(ids(applyPageOp(pages, { op: 'add', page: p('n', 'new', { isPublished: false, showInNav: false }) })), ['h', 'a', 'c', 'n'])
})

test('duplicate copies after the original as an unpublished page out of the menu', () => {
    const next = applyPageOp(pages, { op: 'duplicate', id: 'a', newId: 'a2' })
    assert.deepEqual(ids(next), ['h', 'a', 'a2', 'c'])
    const copy = next[2]
    assert.equal(copy.title, 'About copy')
    assert.equal(copy.slug, 'about-copy')
    assert.equal(copy.isPublished, false)
    assert.equal(copy.showInNav, false)
    copy.sections[0].settings!.heading = 'Changed'
    assert.equal(next[1].sections[0].settings!.heading, 'H', 'the copy is deep')
})

test('duplicate picks a free address', () => {
    const next = applyPageOp([...pages, p('x', 'about-copy')], { op: 'duplicate', id: 'a', newId: 'a2' })
    assert.equal(next.find((x) => x.id === 'a2')!.slug, 'about-copy-2')
})

test('duplicating Home is a no-op', () => {
    assert.equal(applyPageOp(pages, { op: 'duplicate', id: 'h', newId: 'h2' }), pages)
})

test('delete removes a page, never Home', () => {
    assert.deepEqual(ids(applyPageOp(pages, { op: 'delete', id: 'a' })), ['h', 'c'])
    assert.equal(applyPageOp(pages, { op: 'delete', id: 'h' }), pages)
})

test('move reorders, never Home and never to the top', () => {
    assert.deepEqual(ids(applyPageOp(pages, { op: 'move', id: 'c', to: 1 })), ['h', 'c', 'a'])
    assert.equal(applyPageOp(pages, { op: 'move', id: 'h', to: 2 }), pages)
    assert.equal(applyPageOp(pages, { op: 'move', id: 'c', to: 0 }), pages)
    assert.equal(applyPageOp(pages, { op: 'move', id: 'c', to: 9 }), pages)
})

test('rename changes the title', () => {
    assert.equal(applyPageOp(pages, { op: 'rename', id: 'h', title: 'Start' })[0].title, 'Start')
    assert.equal(applyPageOp(pages, { op: 'rename', id: 'a', title: 'About' }), pages, 'same title is a no-op')
})

test('reslug changes the address, never Home', () => {
    assert.equal(applyPageOp(pages, { op: 'reslug', id: 'a', slug: 'our-story' })[1].slug, 'our-story')
    assert.equal(applyPageOp(pages, { op: 'reslug', id: 'h', slug: 'start' }), pages)
})

test('publishing puts a page in the menu; unpublishing takes it out', () => {
    const draft = [pages[0], p('d', 'draft', { isPublished: false, showInNav: false })]
    const on = applyPageOp(draft, { op: 'publish', id: 'd', published: true })[1]
    assert.equal(on.isPublished, true)
    assert.equal(on.showInNav, true)
    const off = applyPageOp(pages, { op: 'publish', id: 'a', published: false })[1]
    assert.equal(off.isPublished, false)
    assert.equal(off.showInNav, false)
    assert.equal(applyPageOp(pages, { op: 'publish', id: 'h', published: false }), pages, 'Home stays published')
})

test('menu toggles a page in or out of the menu, never Home', () => {
    assert.equal(applyPageOp(pages, { op: 'menu', id: 'a', inNav: false })[1].showInNav, false)
    assert.equal(applyPageOp(pages, { op: 'menu', id: 'h', inNav: false }), pages)
})

test('an unknown id is a no-op', () => {
    assert.equal(applyPageOp(pages, { op: 'delete', id: 'zz' }), pages)
})

test('currentPageAfter keeps the open page, or falls back to Home', () => {
    assert.equal(currentPageAfter(pages, 'a'), 'a')
    assert.equal(currentPageAfter(applyPageOp(pages, { op: 'delete', id: 'a' }), 'a'), 'h')
})

const row = (id: string, slug: string, position: number, sections: unknown = [{ type: 'story' }]) => ({
    id, slug, title: slug || 'Home', position, is_published: true, show_in_nav: slug !== 'hidden', sections,
})

test('editorPagesFrom maps rows in position order, Home first', () => {
    const pages = editorPagesFrom([row('a', 'about', 3), row('h', '', 0), row('x', 'hidden', 5)], [{ type: 'hero' }], () => 'new')
    assert.deepEqual(ids(pages), ['h', 'a', 'x'])
    assert.equal(pages[2].showInNav, false)
})

test('editorPagesFrom gives a store with no Home row a Home from the defaults', () => {
    const pages = editorPagesFrom([row('a', 'about', 1)], [{ type: 'hero' }], () => 'new-home')
    assert.deepEqual(pages[0], { id: 'new-home', slug: '', title: 'Home', isPublished: true, showInNav: true, sections: [{ type: 'hero' }] })
})

test('editorPagesFrom fills an empty Home from the defaults', () => {
    assert.deepEqual(editorPagesFrom([row('h', '', 0, [])], [{ type: 'hero' }], () => 'n')[0].sections, [{ type: 'hero' }])
})

test('editorPagesFrom treats non-array sections as empty', () => {
    assert.deepEqual(editorPagesFrom([row('h', '', 0), row('a', 'about', 1, null)], [], () => 'n')[1].sections, [])
})

const seed = (type: string) => ({ type, settings: { heading: `Default ${type}`, eyebrow: 'E' } })

test('pageFromTemplate: a draft out of the menu, address from the title, template copy over the defaults', () => {
    const page = pageFromTemplate(
        { title: 'About us', sections: [{ type: 'story' }, { type: 'columns', settings: { heading: 'Different' } }] },
        '  Our Story ', ['about', 'our-story'], 'new-id', seed,
    )
    assert.equal(page.id, 'new-id')
    assert.equal(page.title, 'Our Story')
    assert.equal(page.slug, 'our-story-2')
    assert.equal(page.isPublished, false)
    assert.equal(page.showInNav, false)
    assert.deepEqual(page.sections, [
        { type: 'story', settings: { heading: 'Default story', eyebrow: 'E' } },
        { type: 'columns', settings: { heading: 'Different', eyebrow: 'E' } },
    ])
})

test('pageFromTemplate falls back to the template title when the title is blank', () => {
    assert.equal(pageFromTemplate({ title: 'FAQ', sections: [{ type: 'faq' }] }, '   ', [], 'n', seed).title, 'FAQ')
})

test('menuMoveTo: up and down among the pages in the same menu group, never past Home', () => {
    const pages: EditorPage[] = [
        p('home', ''), p('a', 'a'), p('x', 'x', { showInNav: false }), p('b', 'b'), p('c', 'c'),
    ]
    // In the menu: home, a, b, c. Out of it: x.
    assert.equal(menuMoveTo(pages, 'b', -1), 1, 'b goes before a')
    assert.equal(menuMoveTo(pages, 'a', 1), 3, 'a goes after b, skipping x (not in the menu)')
    assert.equal(menuMoveTo(pages, 'a', -1), null, 'nothing above a but Home')
    assert.equal(menuMoveTo(pages, 'c', 1), null, 'c is last')
    assert.equal(menuMoveTo(pages, 'home', 1), null, 'Home stays first')
    assert.equal(menuMoveTo(pages, 'x', -1), null, 'x is alone in its group')
    // Applying the move puts the page where the merchant asked.
    const moved = applyPageOp(pages, { op: 'move', id: 'a', to: menuMoveTo(pages, 'a', 1)! })
    assert.deepEqual(moved.filter((x) => x.showInNav).map((x) => x.id), ['home', 'b', 'a', 'c'])
})
