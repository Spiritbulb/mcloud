import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addressError, isValidPageSlug, slugFromTitle, uniqueSlug } from './page-slug-logic'

test('slugFromTitle makes a lowercase hyphenated address', () => {
  assert.equal(slugFromTitle('About us'), 'about-us')
  assert.equal(slugFromTitle('  Eid Sale 2026!! '), 'eid-sale-2026')
  assert.equal(slugFromTitle('Café & Crème'), 'cafe-creme')
  assert.equal(slugFromTitle('!!!'), 'page')
  assert.equal(slugFromTitle('a'.repeat(80)).length, 60)
  assert.ok(!slugFromTitle(`${'a'.repeat(59)} b`).endsWith('-'))
})

test('isValidPageSlug', () => {
  for (const ok of ['about', 'eid-sale-2026', 'a', 'x'.repeat(60)]) assert.equal(isValidPageSlug(ok), true, ok)
  for (const bad of ['', 'About', 'a b', '-a', 'a-', 'a--b', 'a/b', 'x'.repeat(61)]) assert.equal(isValidPageSlug(bad), false, bad)
})

test('uniqueSlug adds the first free number', () => {
  assert.equal(uniqueSlug('about', []), 'about')
  assert.equal(uniqueSlug('about', ['about', 'about-2']), 'about-3')
})

test('addressError explains a bad or taken address, null when fine', () => {
  assert.equal(addressError('our-story', ['about']), null)
  assert.equal(addressError('Our Story', []), 'Use lowercase letters, numbers and single hyphens, up to 60 characters.')
  assert.equal(addressError('', []), 'Use lowercase letters, numbers and single hyphens, up to 60 characters.')
  assert.equal(addressError('about', ['about']), 'Another page already uses this address.')
})
