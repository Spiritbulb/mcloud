import { test } from 'node:test'
import assert from 'node:assert/strict'
import { enabledJobs, jobsDue, jobUrl, JOBS } from './schedule-logic'

const at = (minute: number) => Date.UTC(2026, 11, 22, 12, minute)
const names = (js: { name: string }[]) => js.map((j) => j.name)

test('reconcile runs every 5 minutes and billing every 10', () => {
  assert.deepEqual(names(jobsDue(at(0), JOBS)), ['reconcile', 'bill'])
  assert.deepEqual(names(jobsDue(at(5), JOBS)), ['reconcile'])
  assert.deepEqual(names(jobsDue(at(20), JOBS)), ['reconcile', 'bill'])
  assert.deepEqual(names(jobsDue(at(3), JOBS)), [])
})

test('JOBS picks known names only, ignoring spaces and blanks', () => {
  assert.deepEqual(names(enabledJobs(' reconcile , ,nope')), ['reconcile'])
  assert.deepEqual(names(enabledJobs('')), [])
  assert.deepEqual(names(enabledJobs(undefined)), [])
})

test('jobUrl joins the origin and the absolute path', () => {
  assert.equal(jobUrl('https://staging.mcloud.co.ke', JOBS[1]), 'https://staging.mcloud.co.ke/api/cron/servers/bill')
  assert.equal(jobUrl('https://mcloud.co.ke/', JOBS[0]), 'https://mcloud.co.ke/api/cron/servers/reconcile')
})
