import assert from 'node:assert/strict'
import { forVisitors, newOverPlan, paidFeatures, planNote, type PlanRegistry } from './section-plans'

const registry: PlanRegistry = {
  hero: {
    label: 'Hero',
    schema: [{
      id: 'layout', type: 'select', label: 'Layout', default: 'full',
      options: [
        { value: 'full', label: 'Full-bleed photo' },
        { value: 'minimal', label: 'Text only' },
        { value: 'editorial', label: 'Editorial big type', plan: 'hobby', fallback: 'minimal' },
        { value: 'video', label: 'Video background', plan: 'pro', fallback: 'full' },
      ],
    }],
  },
  faq: { label: 'FAQ', schema: [] },
  logos: { label: 'Logos', plan: 'hobby', schema: [] },
  'shop-look': { label: 'Shop the look', plan: 'pro', schema: [] },
}

const videoHero = { type: 'hero', settings: { layout: 'video' } }
const shopLook = { type: 'shop-look', settings: { heading: 'A' } }

// What a section needs
assert.deepEqual(paidFeatures(videoHero, registry).map((f) => f.key), ['hero.layout:video'])
assert.deepEqual(paidFeatures(shopLook, registry).map((f) => f.plan), ['pro'])
assert.deepEqual(paidFeatures({ type: 'faq' }, registry), [])
assert.deepEqual(paidFeatures({ type: 'gone' }, registry), [], 'an unknown type needs nothing')

// A store that dropped from Pro keeps its saved paid things and can still save other edits
const saved = [videoHero, { type: 'faq' }, shopLook]
const reordered = [{ type: 'faq', settings: { heading: 'Questions' } }, shopLook, { ...videoHero, settings: { ...videoHero.settings, height: 'tall' } }]
assert.equal(newOverPlan(reordered, saved, 'free', registry), null, 'moving and editing saved paid sections is allowed')
assert.equal(newOverPlan([{ type: 'faq' }], saved, 'free', registry), null, 'deleting them is allowed')

// Adding or duplicating something above the plan is refused, naming the plan
assert.deepEqual(newOverPlan([...saved, shopLook], saved, 'free', registry), { plan: 'pro', label: 'Shop the look' }, 'a duplicate is new')
assert.deepEqual(newOverPlan([{ type: 'hero', settings: { layout: 'editorial' } }], [{ type: 'hero' }], 'free', registry), { plan: 'hobby', label: 'Editorial big type' })
assert.equal(newOverPlan([{ type: 'logos' }], [], 'hobby', registry), null, 'a Hobby store may add Logos')
assert.deepEqual(newOverPlan([{ type: 'logos' }], [], 'free', registry), { plan: 'hobby', label: 'Logos' })
assert.equal(newOverPlan([shopLook, videoHero], [], 'pro', registry), null, 'Pro may add anything')
// Switching a saved Pro layout to a different paid layout is a change
assert.deepEqual(newOverPlan([{ type: 'hero', settings: { layout: 'editorial' } }], [videoHero], 'free', registry), { plan: 'hobby', label: 'Editorial big type' })

// What visitors see
assert.deepEqual(forVisitors(videoHero, 'free', registry), { type: 'hero', settings: { layout: 'full' } })
assert.deepEqual(forVisitors({ type: 'hero', settings: { layout: 'editorial', overlay: 'none' } }, 'free', registry), { type: 'hero', settings: { layout: 'minimal', overlay: 'none' } })
assert.equal(forVisitors(shopLook, 'free', registry), null)
assert.equal(forVisitors(shopLook, 'hobby', registry), null)
assert.deepEqual(forVisitors(shopLook, 'pro', registry), shopLook)
assert.deepEqual(forVisitors(videoHero, 'pro', registry), videoHero)
const faq = { type: 'faq' }
assert.equal(forVisitors(faq, 'free', registry), faq, 'a free section is passed through untouched')

// The Editor's note
assert.equal(planNote(videoHero, 'free', registry), 'Video background needs the Pro plan. Visitors see Full-bleed photo until you upgrade.')
assert.equal(planNote(shopLook, 'hobby', registry), 'Shop the look needs the Pro plan. Visitors do not see this section until you upgrade.')
assert.equal(planNote(videoHero, 'pro', registry), null)
console.log('section-plans.test.ts: all assertions passed')
