// Agent config and state files in the state directory (mode 0700, files 0600).
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { NetState } from './stats'

export type AgentConfig = { platformUrl: string; enrolToken?: string }
export type AgentState = { serverUuid: string; platformPublicKeys: string[]; net?: NetState }

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeAtomic(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, file)
}

const configPath = (dir: string) => path.join(dir, 'config.json')
const statePath = (dir: string) => path.join(dir, 'state.json')

export function loadConfig(dir: string): AgentConfig | null {
  const v = readJson(configPath(dir)) as Partial<AgentConfig> | null
  if (!v || typeof v.platformUrl !== 'string' || !v.platformUrl) return null
  return {
    platformUrl: v.platformUrl,
    ...(typeof v.enrolToken === 'string' && v.enrolToken ? { enrolToken: v.enrolToken } : {}),
  }
}

export function loadState(dir: string): AgentState | null {
  const v = readJson(statePath(dir)) as Partial<AgentState> | null
  if (!v || typeof v.serverUuid !== 'string' || !Array.isArray(v.platformPublicKeys)) return null
  return v as AgentState
}

export function saveState(dir: string, s: AgentState): void {
  writeAtomic(statePath(dir), s)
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
