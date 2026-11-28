import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cpuPercent, createStatsSampler, defaultInterface, nextNetState, parseCpuTimes, parseMeminfo, parseTxBytes } from './stats'
import type { NetState } from './stats'

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8')

test('parseCpuTimes sums user..steal; idle is idle + iowait', () => {
  assert.deepEqual(parseCpuTimes(fx('proc-stat.txt')), { idle: 22399142, total: 25495971 })
})

test('cpuPercent', () => {
  const a = { idle: 100, total: 200 }
  assert.equal(cpuPercent(a, a), 0)
  assert.equal(cpuPercent(a, { idle: 125, total: 300 }), 75)
  assert.equal(cpuPercent(a, { idle: 100, total: 300 }), 100)
})

test('parseMeminfo uses MemAvailable, kB to bytes', () => {
  assert.deepEqual(parseMeminfo(fx('proc-meminfo.txt')), { usedBytes: 4104204 * 1024, totalBytes: 7454764 * 1024 })
})

test('defaultInterface and parseTxBytes', () => {
  assert.equal(defaultInterface(fx('proc-net-route.txt')), 'wlp4s0')
  assert.equal(defaultInterface('Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\n'), null)
  assert.equal(parseTxBytes(fx('proc-net-dev.txt'), 'wlp4s0'), 265248552)
  assert.equal(parseTxBytes(fx('proc-net-dev.txt'), 'lo'), 218758954)
  assert.equal(parseTxBytes(fx('proc-net-dev.txt'), 'eth9'), null)
})

test('nextNetState', () => {
  const first = nextNetState(null, 1000, '2026-11')
  assert.deepEqual(first, { month: '2026-11', lastTx: 1000, outBytesMonth: 0 })
  const grown = nextNetState(first, 1500, '2026-11')
  assert.equal(grown.outBytesMonth, 500)
  const rebooted = nextNetState(grown, 200, '2026-11')
  assert.deepEqual(rebooted, { month: '2026-11', lastTx: 200, outBytesMonth: 700 })
  const next = nextNetState(rebooted, 900, '2026-12')
  assert.deepEqual(next, { month: '2026-12', lastTx: 900, outBytesMonth: 0 })
  assert.equal(nextNetState(next, 1000, '2026-12').outBytesMonth, 100)
})

function makeIo(over: { stat?: () => string; saved?: NetState[]; loaded?: NetState | null } = {}) {
  const files: Record<string, () => string> = {
    '/proc/stat': over.stat ?? (() => fx('proc-stat.txt')),
    '/proc/meminfo': () => fx('proc-meminfo.txt'),
    '/proc/net/route': () => fx('proc-net-route.txt'),
    '/proc/net/dev': () => fx('proc-net-dev.txt'),
  }
  return {
    readFile: async (p: string) => files[p](),
    statfs: async () => ({ bavail: 250n, blocks: 1000n, bsize: 4096 }),
    cores: () => 4,
    loadNet: () => over.loaded ?? null,
    saveNet: (s: NetState) => { over.saved?.push(s) },
    now: () => Date.UTC(2026, 10, 28),
  }
}

test('snapshot: disk, memory, cores, network', async () => {
  const saved: NetState[] = []
  const s = createStatsSampler(makeIo({ saved, loaded: { month: '2026-11', lastTx: 265000000, outBytesMonth: 5 } }))
  const snap = await s.snapshot()
  assert.deepEqual(snap.disk, { usedBytes: 750 * 4096, totalBytes: 1000 * 4096 })
  assert.deepEqual(snap.memory, { usedBytes: 4104204 * 1024, totalBytes: 7454764 * 1024 })
  assert.equal(snap.cpu.cores, 4)
  assert.equal(snap.network.outBytesMonth, 5 + 248552)
  assert.equal(saved.length, 1)
  assert.deepEqual(snap.history.memory, [55])
})

test('history keeps 30 samples, oldest dropped', async () => {
  let n = 0
  const stat = () => {
    n++
    // each sample adds 100 total ticks, n of them idle -> percent 100 - n, floored at 0
    const idle = (n * (n - 1)) / 2
    return `cpu  ${n * 100 - idle} 0 0 ${idle} 0 0 0 0\n`
  }
  const s = createStatsSampler(makeIo({ stat }))
  for (let i = 0; i < 31; i++) await s.sample()
  const { history } = await s.snapshot()
  assert.equal(history.cpu.length, 30)
  assert.equal(history.memory.length, 30)
  // sample k (k>=2) has idle delta k-1 of 100 -> 101-k percent; k=1 is 0
  assert.equal(history.cpu[0], 99)
  assert.equal(history.cpu[29], 70)
})
