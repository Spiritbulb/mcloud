import assert from 'node:assert/strict'
import { safeUrl } from './safe-url'

assert.equal(safeUrl('https://a.co/x?y=1'), 'https://a.co/x?y=1')
assert.equal(safeUrl('http://a.co'), 'http://a.co')
assert.equal(safeUrl('  https://a.co  '), 'https://a.co')
assert.equal(safeUrl('wa.me/254700000000'), 'https://wa.me/254700000000')
assert.equal(safeUrl('https://wa.me/254700000000?text=hi'), 'https://wa.me/254700000000?text=hi')
assert.equal(safeUrl('tel:+254700000000'), 'tel:+254700000000')
assert.equal(safeUrl('mailto:a@b.co'), 'mailto:a@b.co')
assert.equal(safeUrl('/store/x/y'), '/store/x/y')
assert.equal(safeUrl('#faq'), '#faq')
for (const bad of ['javascript:alert(1)', '  JaVaScRiPt:x', 'java\tscript:x', 'java\nscript:x', '//evil.com', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '/\\evil.com', '', '   ']) {
  assert.equal(safeUrl(bad), '', `rejects ${JSON.stringify(bad)}`)
}
for (const notString of [null, undefined, 3, {}, ['https://a.co']]) assert.equal(safeUrl(notString), '')
assert.equal(safeUrl('https://a.co/"onmouseover="x'), 'https://a.co/%22onmouseover=%22x', 'quotes are encoded')
// A saved link without its scheme (an old gallery button) keeps working
assert.equal(safeUrl('instagram.com/duka'), 'https://instagram.com/duka')
assert.equal(safeUrl('www.duka.co.ke'), 'https://www.duka.co.ke')
assert.equal(safeUrl('shop.example.com?ref=x'), 'https://shop.example.com?ref=x')
for (const bad of ['duka', 'evil.com:javascript', 'a.b/../x javascript:']) assert.notEqual(safeUrl(bad).startsWith('javascript'), true)
assert.equal(safeUrl('duka'), '', 'a bare word is not a link')
console.log('safe-url.test.ts: all assertions passed')

// The gallery's link button goes through the filter in every theme.
import { renderTemplate, themeIds } from './index'
for (const theme of themeIds()) {
  const store = { slug: 's', settings: { galleryPhotos: [{ image: 'a.jpg', caption: 'c' }] } }
  const bad = await renderTemplate(`${theme}/sections/gallery`, { store, section: { ctaUrl: 'javascript:alert(1)' } })
  assert.ok(!bad.includes('javascript:'), `${theme} gallery drops a javascript: link`)
  const good = await renderTemplate(`${theme}/sections/gallery`, { store, section: { ctaUrl: 'https://ig.com/x' } })
  assert.ok(good.includes('href="https://ig.com/x"'), `${theme} gallery keeps a real link`)
}
