import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageSections } from './page-sections-logic'

const HOME_DEFAULTS = [{ type: 'hero' }]
const ABOUT = [{ type: 'story' }]
const DRAFT = [{ type: 'faq' }]

test('Home with no row renders the defaults', () => {
  assert.deepEqual(pageSections({ pageSlug: '', stored: null, draft: null, homeDefaults: HOME_DEFAULTS }), HOME_DEFAULTS)
})

test('Home with an empty row renders the defaults', () => {
  assert.deepEqual(pageSections({ pageSlug: '', stored: [], draft: null, homeDefaults: HOME_DEFAULTS }), HOME_DEFAULTS)
})

test('a draft overrides what is stored', () => {
  assert.deepEqual(pageSections({ pageSlug: '', stored: ABOUT, draft: DRAFT, homeDefaults: HOME_DEFAULTS }), DRAFT)
  assert.deepEqual(pageSections({ pageSlug: 'about', stored: ABOUT, draft: DRAFT, homeDefaults: HOME_DEFAULTS }), DRAFT)
})

test('another page renders its stored sections', () => {
  assert.deepEqual(pageSections({ pageSlug: 'about', stored: ABOUT, draft: null, homeDefaults: HOME_DEFAULTS }), ABOUT)
})

test('another page with no row or no sections is not found', () => {
  assert.equal(pageSections({ pageSlug: 'about', stored: null, draft: null, homeDefaults: HOME_DEFAULTS }), null)
  assert.equal(pageSections({ pageSlug: 'about', stored: [], draft: null, homeDefaults: HOME_DEFAULTS }), null)
})

test('an unsaved page renders from its draft alone', () => {
  assert.deepEqual(pageSections({ pageSlug: 'new-page', stored: null, draft: DRAFT, homeDefaults: HOME_DEFAULTS }), DRAFT)
})
