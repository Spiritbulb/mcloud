// apps/web/lib/server-samples.ts
// Sample data for the panel sections the agent cannot back yet (see panel-gate.ts). Pure and
// deterministic: the same server and time give the same numbers, so a refresh does not reshuffle the
// screen. Only ever shown in a preview, under a "Sample data" notice.

export const METRIC_RANGES = {
  '1h': { label: 'Last hour', points: 60, stepMs: 60_000 },
  '24h': { label: 'Last 24 hours', points: 96, stepMs: 15 * 60_000 },
  '7d': { label: 'Last 7 days', points: 168, stepMs: 60 * 60_000 },
} as const

export type MetricRange = keyof typeof METRIC_RANGES

/** cpu, memory and disk in percent; netIn and netOut in bytes a second. */
export type MetricPoint = { at: number; cpu: number; memory: number; disk: number; netIn: number; netOut: number }

export type SampleLog = {
  at: number
  source: 'system' | 'docker' | 'ssh' | 'agent' | 'firewall'
  level: 'info' | 'warn' | 'error'
  message: string
}

export type SampleBackup = { id: string; takenAt: number; sizeBytes: number; kind: 'daily' | 'manual'; state: 'done' }

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** mulberry32: a small seeded generator, so samples repeat exactly. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round1 = (v: number) => Math.round(v * 10) / 10
const HOUR = 3_600_000
const DAY = 24 * HOUR

export function sampleMetrics(seed: string, now: number, range: MetricRange): MetricPoint[] {
  const { points, stepMs } = METRIC_RANGES[range]
  const end = Math.floor(now / stepMs) * stepMs
  const s = hash(seed)
  const baseCpu = 12 + (s % 20)
  const baseMem = 38 + (s % 25)
  const diskStart = 30 + (s % 30)
  const out: MetricPoint[] = []
  for (let i = 0; i < points; i++) {
    const at = end - (points - 1 - i) * stepMs
    // Noise is keyed on the timestamp, so overlapping ranges agree where they overlap.
    const r = rng(s ^ Math.floor(at / 60_000))
    const hourOfDay = ((at / HOUR) % 24 + 3) % 24 // East Africa Time
    const daytime = Math.max(0, Math.sin(((hourOfDay - 6) / 24) * 2 * Math.PI)) // busier 08:00-20:00
    const spike = r() > 0.97 ? 35 * r() : 0
    const cpu = clamp(baseCpu + daytime * 25 + (r() - 0.5) * 10 + spike, 0.5, 100)
    const memory = clamp(baseMem + daytime * 8 + (r() - 0.5) * 4, 1, 100)
    const disk = clamp(diskStart + ((at % (30 * DAY)) / (30 * DAY)) * 6, 1, 100)
    const netIn = Math.max(0, (40_000 + daytime * 260_000) * (0.7 + r() * 0.6))
    const netOut = Math.max(0, (90_000 + daytime * 900_000) * (0.7 + r() * 0.6) + spike * 20_000)
    out.push({ at, cpu: round1(cpu), memory: round1(memory), disk: round1(disk), netIn: Math.round(netIn), netOut: Math.round(netOut) })
  }
  return out
}

const LOG_TEMPLATES: ReadonlyArray<Omit<SampleLog, 'at'> & { weight: number }> = [
  { weight: 6, source: 'docker', level: 'info', message: 'web: GET / 200 in 14ms' },
  { weight: 5, source: 'docker', level: 'info', message: 'web: GET /api/products 200 in 38ms' },
  { weight: 2, source: 'docker', level: 'warn', message: 'web: slow request GET /checkout took 2.4s' },
  { weight: 1, source: 'docker', level: 'error', message: 'postgres: FATAL: password authentication failed for user "app"' },
  { weight: 2, source: 'docker', level: 'info', message: 'postgres: checkpoint complete: wrote 412 buffers (2.5%)' },
  { weight: 3, source: 'ssh', level: 'info', message: 'Accepted publickey for root from 41.90.64.12 port 52144' },
  { weight: 4, source: 'ssh', level: 'warn', message: 'Invalid user admin from 185.220.101.4 port 40112' },
  { weight: 4, source: 'firewall', level: 'info', message: 'Blocked TCP 45.148.10.81:51230 -> port 3389' },
  { weight: 2, source: 'firewall', level: 'info', message: 'Blocked TCP 194.180.48.7:60122 -> port 5432' },
  { weight: 3, source: 'agent', level: 'info', message: 'Heartbeat sent' },
  { weight: 1, source: 'agent', level: 'info', message: 'Health check from the panel answered in 6ms' },
  { weight: 1, source: 'system', level: 'info', message: 'apt: 3 packages can be upgraded' },
  { weight: 1, source: 'system', level: 'warn', message: 'Disk / is 78% full' },
  { weight: 1, source: 'system', level: 'error', message: 'Out of memory: killed process 2231 (node)' },
  { weight: 1, source: 'system', level: 'info', message: 'systemd: Started Daily apt download activities' },
]
const LOG_WEIGHT = LOG_TEMPLATES.reduce((n, t) => n + t.weight, 0)

export function sampleLogs(seed: string, now: number, count = 150): SampleLog[] {
  const r = rng(hash(`${seed}:logs:${Math.floor(now / 60_000)}`))
  const out: SampleLog[] = []
  let at = now - Math.floor(r() * 20_000)
  for (let i = 0; i < count; i++) {
    // The first few walk through every template, so each source and level is always present.
    let pick = i < LOG_TEMPLATES.length ? LOG_TEMPLATES[i] : undefined
    if (!pick) {
      let n = r() * LOG_WEIGHT
      pick = LOG_TEMPLATES.find((t) => (n -= t.weight) < 0) ?? LOG_TEMPLATES[0]
    }
    const { source, level, message } = pick
    out.push({ at, source, level, message })
    at -= Math.floor(5_000 + r() * 90_000)
  }
  return out.sort((a, b) => b.at - a.at)
}

export function sampleBackups(seed: string, now: number): { schedule: { hourEat: number; keep: number }; backups: SampleBackup[] } {
  const s = hash(seed)
  const r = rng(s)
  const baseSize = (6 + (s % 10)) * 1024 ** 3
  // Daily at 02:00 East Africa Time (23:00 UTC the day before).
  const lastDaily = Math.floor((now - 23 * HOUR) / DAY) * DAY + 23 * HOUR
  const backups: SampleBackup[] = Array.from({ length: 7 }, (_, i) => ({
    id: `bk-${(s + i).toString(36)}`,
    takenAt: lastDaily - i * DAY,
    sizeBytes: Math.round(baseSize * (1 - i * 0.01) * (0.98 + r() * 0.04)),
    kind: 'daily' as const,
    state: 'done' as const,
  }))
  const manualAt = lastDaily - 3 * DAY + 11 * HOUR
  backups.push({ id: `bk-m-${s.toString(36)}`, takenAt: Math.min(manualAt, now), sizeBytes: Math.round(baseSize * 0.97), kind: 'manual', state: 'done' })
  backups.sort((a, b) => b.takenAt - a.takenAt)
  return { schedule: { hourEat: 2, keep: 7 }, backups }
}

export function sampleConsole(hostname: string, ip: string): string[] {
  const p = `root@${hostname}:~#`
  return [
    `Welcome to Ubuntu 24.04.1 LTS (GNU/Linux 6.8.0-49-generic x86_64)`,
    ``,
    `  System load:  0.08              Processes:             131`,
    `  Usage of /:   31.4% of 48.27GB  Users logged in:       0`,
    `  Memory usage: 42%               IPv4 address for eth0: ${ip}`,
    ``,
    `${p} docker ps --format 'table {{.Names}}\\t{{.Status}}'`,
    `NAMES      STATUS`,
    `web        Up 3 days`,
    `postgres   Up 3 days (healthy)`,
    `${p} df -h /`,
    `Filesystem      Size  Used Avail Use% Mounted on`,
    `/dev/vda1        49G   16G   33G  32% /`,
    `${p} `,
  ]
}

/** Sizes offered by the resize sample on Settings. Real resizing will list UpCloud's plans and prices. */
export const SAMPLE_PLANS: ReadonlyArray<{ name: string; cores: number; memoryGb: number; diskGb: number; monthlyKes: number }> = [
  { name: '1xCPU-2GB', cores: 1, memoryGb: 2, diskGb: 50, monthlyKes: 1_300 },
  { name: '2xCPU-4GB', cores: 2, memoryGb: 4, diskGb: 80, monthlyKes: 2_600 },
  { name: '4xCPU-8GB', cores: 4, memoryGb: 8, diskGb: 160, monthlyKes: 5_200 },
  { name: '6xCPU-16GB', cores: 6, memoryGb: 16, diskGb: 320, monthlyKes: 10_400 },
]

/** Bytes a second, in the units people read network traffic in (bits). */
export function formatRate(bytesPerSecond: number): string {
  const bits = bytesPerSecond * 8
  if (bits >= 1e9) return `${(bits / 1e9).toFixed(1)} Gb/s`
  if (bits >= 1e6) return `${(bits / 1e6).toFixed(bits >= 1e7 ? 0 : 1)} Mb/s`
  if (bits >= 1e3) return `${Math.round(bits / 1e3)} kb/s`
  return `${Math.round(bits)} b/s`
}
