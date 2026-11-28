// Host statistics read from /proc and statfs, sampled once a minute.
import type { AgentStats } from '@mcloud/agent-protocol/types'

export type CpuTimes = { idle: number; total: number }
export type NetState = { month: string; lastTx: number; outBytesMonth: number }

const HISTORY = 30

export function parseCpuTimes(procStat: string): CpuTimes {
  const line = procStat.split('\n').find((l) => l.startsWith('cpu '))
  if (!line) throw new Error('no cpu line')
  const f = line.trim().split(/\s+/).slice(1, 9).map(Number)
  while (f.length < 8) f.push(0)
  return { idle: f[3] + f[4], total: f.reduce((a, b) => a + b, 0) }
}

export function cpuPercent(a: CpuTimes, b: CpuTimes): number {
  const total = b.total - a.total
  if (total <= 0) return 0
  const idle = b.idle - a.idle
  return Math.min(100, Math.max(0, Math.round((1 - idle / total) * 100)))
}

export function parseMeminfo(text: string): { usedBytes: number; totalBytes: number } {
  const kb = (key: string) => {
    const m = text.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))
    if (!m) throw new Error(`no ${key}`)
    return Number(m[1])
  }
  const total = kb('MemTotal')
  const available = kb('MemAvailable')
  return { usedBytes: (total - available) * 1024, totalBytes: total * 1024 }
}

export function defaultInterface(procNetRoute: string): string | null {
  for (const line of procNetRoute.split('\n').slice(1)) {
    const c = line.trim().split(/\s+/)
    if (c.length > 7 && c[1] === '00000000' && c[7] === '00000000') return c[0]
  }
  return null
}

export function parseTxBytes(procNetDev: string, iface: string): number | null {
  for (const line of procNetDev.split('\n')) {
    const i = line.indexOf(':')
    if (i < 0 || line.slice(0, i).trim() !== iface) continue
    const c = line.slice(i + 1).trim().split(/\s+/)
    const tx = Number(c[8])
    return Number.isFinite(tx) ? tx : null
  }
  return null
}

export function nextNetState(prev: NetState | null, txBytes: number, month: string): NetState {
  if (!prev) return { month, lastTx: txBytes, outBytesMonth: 0 }
  // A smaller counter means a reboot: the new counter is all new traffic.
  const delta = txBytes >= prev.lastTx ? txBytes - prev.lastTx : txBytes
  if (prev.month !== month) return { month, lastTx: txBytes, outBytesMonth: 0 }
  return { month, lastTx: txBytes, outBytesMonth: prev.outBytesMonth + delta }
}

export type StatsIo = {
  readFile(p: string): Promise<string>
  statfs(p: string): Promise<{ bavail: bigint | number; blocks: bigint | number; bsize: number }>
  cores(): number
  loadNet(): NetState | null
  saveNet(s: NetState): void
  now(): number
}

const pct = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : 0)

export function createStatsSampler(io: StatsIo): { sample(): Promise<void>; snapshot(): Promise<AgentStats> } {
  let lastCpu: CpuTimes | null = null
  let cpu = 0
  let net = io.loadNet()
  const cpuHistory: number[] = []
  const memHistory: number[] = []

  async function readNet(): Promise<void> {
    try {
      const iface = defaultInterface(await io.readFile('/proc/net/route'))
      if (!iface) return
      const tx = parseTxBytes(await io.readFile('/proc/net/dev'), iface)
      if (tx === null) return
      net = nextNetState(net, tx, new Date(io.now()).toISOString().slice(0, 7))
      io.saveNet(net)
    } catch {
      // Network counters are best effort.
    }
  }

  async function sample(): Promise<void> {
    const times = parseCpuTimes(await io.readFile('/proc/stat'))
    cpu = lastCpu ? cpuPercent(lastCpu, times) : 0
    lastCpu = times
    const mem = parseMeminfo(await io.readFile('/proc/meminfo'))
    cpuHistory.push(cpu)
    memHistory.push(pct(mem.usedBytes, mem.totalBytes))
    if (cpuHistory.length > HISTORY) cpuHistory.shift()
    if (memHistory.length > HISTORY) memHistory.shift()
    await readNet()
  }

  async function snapshot(): Promise<AgentStats> {
    if (!lastCpu) await sample()
    const memory = parseMeminfo(await io.readFile('/proc/meminfo'))
    const fs = await io.statfs('/')
    const bsize = Number(fs.bsize)
    const totalBytes = Number(fs.blocks) * bsize
    const usedBytes = (Number(fs.blocks) - Number(fs.bavail)) * bsize
    return {
      cpu: { percent: cpu, cores: io.cores() },
      memory,
      disk: { usedBytes, totalBytes },
      network: { outBytesMonth: net?.outBytesMonth ?? 0 },
      history: { cpu: [...cpuHistory], memory: [...memHistory] },
    }
  }

  return { sample, snapshot }
}
