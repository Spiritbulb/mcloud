import { test } from 'node:test'
import assert from 'node:assert/strict'
import { METRIC_RANGES, sampleBackups, sampleConsole, sampleLogs, sampleMetrics } from './server-samples.ts'

const NOW = Date.parse('2026-12-02T12:34:56Z')

test('metrics are deterministic per server and time, and differ between servers', () => {
  assert.deepEqual(sampleMetrics('a', NOW, '24h'), sampleMetrics('a', NOW, '24h'))
  assert.notDeepEqual(sampleMetrics('a', NOW, '24h'), sampleMetrics('b', NOW, '24h'))
})

test('each range has its point count and step, oldest first, ending at the last whole step', () => {
  for (const [range, { points, stepMs }] of Object.entries(METRIC_RANGES)) {
    const m = sampleMetrics('a', NOW, range as keyof typeof METRIC_RANGES)
    assert.equal(m.length, points, range)
    for (let i = 1; i < m.length; i++) assert.equal(m[i].at - m[i - 1].at, stepMs, range)
    assert.equal(m.at(-1)!.at, Math.floor(NOW / stepMs) * stepMs, range)
  }
})

test('percentages stay within 0-100 and traffic is never negative', () => {
  for (const range of Object.keys(METRIC_RANGES) as (keyof typeof METRIC_RANGES)[]) {
    for (const p of sampleMetrics('seed-x', NOW, range)) {
      for (const v of [p.cpu, p.memory, p.disk]) assert.ok(v >= 0 && v <= 100, `${range} ${v}`)
      assert.ok(p.netIn >= 0 && p.netOut >= 0)
    }
  }
})

test('logs are newest first, all in the past, and cover every source', () => {
  const logs = sampleLogs('a', NOW)
  assert.ok(logs.length >= 50)
  for (let i = 1; i < logs.length; i++) assert.ok(logs[i - 1].at >= logs[i].at)
  assert.ok(logs.every((l) => l.at <= NOW))
  assert.deepEqual(new Set(logs.map((l) => l.source)), new Set(['system', 'docker', 'ssh', 'agent', 'firewall']))
  assert.ok(logs.some((l) => l.level === 'warn') && logs.some((l) => l.level === 'error'))
  assert.deepEqual(sampleLogs('a', NOW), logs)
})

test('backups: a daily one for each of the last 7 days plus a manual one, newest first', () => {
  const { schedule, backups } = sampleBackups('a', NOW)
  assert.equal(schedule.keep, 7)
  assert.equal(backups.filter((b) => b.kind === 'daily').length, 7)
  assert.equal(backups.filter((b) => b.kind === 'manual').length, 1)
  for (let i = 1; i < backups.length; i++) assert.ok(backups[i - 1].takenAt > backups[i].takenAt)
  assert.ok(backups.every((b) => b.takenAt <= NOW && b.sizeBytes > 0))
})

test('the console transcript names the server', () => {
  const lines = sampleConsole('web-1', '203.0.113.24')
  assert.ok(lines.some((l) => l.includes('root@web-1')))
  assert.ok(lines.length > 5)
})

test('formatRate reads bytes a second as bits', async () => {
  const { formatRate } = await import('./server-samples.ts')
  assert.equal(formatRate(0), '0 b/s')
  assert.equal(formatRate(100), '800 b/s')
  assert.equal(formatRate(125_000), '1.0 Mb/s')
  assert.equal(formatRate(12_500_000), '100 Mb/s')
  assert.equal(formatRate(250_000_000), '2.0 Gb/s')
})
