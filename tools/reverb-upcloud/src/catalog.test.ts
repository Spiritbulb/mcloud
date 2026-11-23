import test from 'node:test'
import assert from 'node:assert/strict'
import { PLANS, TEMPLATES, ZONES, findPlan, planLimits, findTemplate } from './catalog.ts'
import { PLAN_EUR_PRICE } from '../../../apps/web/lib/pricing-dc.ts'
import { osFamilyOf } from '../../../apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/new/new-server-logic.ts'

test('every plan has a price in the app', () => {
  assert.deepEqual(PLANS.map(p => p.name), ['STARTER-1xCPU-1GB','STARTER-1xCPU-2GB','STARTER-2xCPU-2GB','PREMIUM-1xCPU-1GB','PREMIUM-1xCPU-2GB','PREMIUM-2xCPU-2GB'])
  for (const p of PLANS) assert.ok(PLAN_EUR_PRICE[p.name], p.name)
})
test('plan limits follow the name', () => {
  assert.deepEqual(planLimits(findPlan('STARTER-2xCPU-2GB')!), { cpu: '2', memoryMiB: 2048 })
  assert.deepEqual(planLimits(findPlan('PREMIUM-1xCPU-1GB')!), { cpu: '1', memoryMiB: 1024 })
})
test('templates are recognised by the form', () => {
  assert.deepEqual(TEMPLATES.map(t => osFamilyOf(t.title)), ['ubuntu', 'ubuntu', 'debian'])
  assert.equal(new Set(TEMPLATES.map(t => t.uuid)).size, 3)
  assert.equal(findTemplate(TEMPLATES[2].uuid)?.image.alias, 'debian/12/cloud')
})
test('one public zone', () => {
  assert.deepEqual(ZONES, [{ id: 'nl-ams1', description: 'Reverb test host', public: 'yes' }])
})
