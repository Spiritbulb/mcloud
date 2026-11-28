// Agent config and state files in the state directory (mode 0700, files 0600).
// state.json (server uuid and trusted keys) is written once, at enrolment; losing it strands the
// server, so every write is fsynced. The network counter changes every minute and lives apart, in
// net.json, so a crash mid-write can only ever cost the month's traffic count.
import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs'
import path from 'node:path'
import type { NetState } from './stats'

export type AgentConfig = { platformUrl: string; enrolToken?: string }
export type AgentState = { serverUuid: string; platformPublicKeys: string[] }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function fsyncDir(dir: string): void {
  let fd: number | null = null
  try {
    fd = openSync(dir, 'r')
    fsyncSync(fd)
  } catch {
    // some filesystems cannot fsync a directory; the rename is still atomic
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/** Write to a temp file, fsync it, rename it over the target, then fsync the directory. */
export function writeAtomic(file: string, data: unknown): void {
  const dir = path.dirname(file)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = `${file}.tmp`
  const fd = openSync(tmp, 'w', 0o600)
  try {
    writeSync(fd, JSON.stringify(data))
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  chmodSync(tmp, 0o600)
  renameSync(tmp, file)
  fsyncDir(dir)
}

const configPath = (dir: string) => path.join(dir, 'config.json')
const statePath = (dir: string) => path.join(dir, 'state.json')
const netPath = (dir: string) => path.join(dir, 'net.json')

export function loadConfig(dir: string): AgentConfig | null {
  const v = readJson(configPath(dir)) as Partial<AgentConfig> | null
  if (!v || typeof v.platformUrl !== 'string' || !v.platformUrl) return null
  return {
    platformUrl: v.platformUrl,
    ...(typeof v.enrolToken === 'string' && v.enrolToken ? { enrolToken: v.enrolToken } : {}),
  }
}

/** The saved enrolment, or null when there is none or it is unusable (logged, so the cause is clear). */
export function loadState(dir: string, log: (msg: string) => void = console.error): AgentState | null {
  const file = statePath(dir)
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  let parsed: unknown = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  const v = (parsed && typeof parsed === 'object' ? parsed : {}) as { serverUuid?: unknown; platformPublicKeys?: unknown }
  const uuid = v.serverUuid
  const keys = v.platformPublicKeys
  if (
    typeof uuid !== 'string' ||
    !UUID_RE.test(uuid) ||
    !Array.isArray(keys) ||
    keys.length === 0 ||
    !keys.every((k): k is string => typeof k === 'string' && k.length > 0)
  ) {
    log(`[mcloud-agent] ${file} is unreadable or incomplete (needs a server uuid and the platform keys); ignoring it`)
    return null
  }
  return { serverUuid: uuid, platformPublicKeys: keys }
}

/** Written at enrolment only. */
export function saveState(dir: string, s: AgentState): void {
  writeAtomic(statePath(dir), { serverUuid: s.serverUuid, platformPublicKeys: s.platformPublicKeys })
}

function asNet(v: unknown): NetState | null {
  const n = v as Partial<NetState> | null
  if (!n || typeof n !== 'object') return null
  if (typeof n.month !== 'string' || typeof n.lastTx !== 'number' || typeof n.outBytesMonth !== 'number') return null
  return { month: n.month, lastTx: n.lastTx, outBytesMonth: n.outBytesMonth }
}

/** net.json, or (once, for an agent that kept it there) the `net` field of an older state.json. */
export function loadNet(dir: string): NetState | null {
  const own = asNet(readJson(netPath(dir)))
  if (own) return own
  const legacy = readJson(statePath(dir)) as { net?: unknown } | null
  return asNet(legacy?.net)
}

export function saveNet(dir: string, net: NetState): void {
  writeAtomic(netPath(dir), net)
}

/** Removes the single-use enrolment token from config.json, keeping the platform URL. */
export function clearToken(dir: string): void {
  const config = loadConfig(dir)
  if (!config) return
  writeAtomic(configPath(dir), { platformUrl: config.platformUrl })
}

export function startupPlan(config: AgentConfig | null, state: AgentState | null): 'serve' | 'enrol' | 'nothing' {
  if (state) return 'serve'
  if (config?.enrolToken) return 'enrol'
  return 'nothing'
}

/**
 * EX_CONFIG. The agent exits with it when it cannot run without someone fixing its files (no token
 * and no saved state, or a pinned certificate that has gone). The systemd unit lists it in
 * RestartPreventExitStatus, so systemd stops restarting instead of looping every 5 s.
 */
export const EX_CONFIG = 78

/** A problem that restarting will not fix. */
export class AgentConfigError extends Error {}

export function exitCodeFor(err: unknown): number {
  return err instanceof AgentConfigError ? EX_CONFIG : 1
}
