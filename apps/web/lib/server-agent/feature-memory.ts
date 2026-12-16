// apps/web/lib/server-agent/feature-memory.ts
// What each server's agent last said it can do, kept for a minute. A panel action used to ask the
// agent for its health before every change only to check the feature, one more trip through the
// relay each time. Every panel page asks for health anyway and refreshes this, so an action right
// after a page load needs no extra trip. Only a feature the agent did report is taken from memory;
// anything else is asked again. Memory is per server process, so a cold start simply asks.
import { hasFeature } from '@mcloud/agent-protocol/features'
import type { AgentFeature, AgentHealth } from './types'

export const FEATURE_MEMORY_MS = 60_000

const known = new Map<string, { health: Pick<AgentHealth, 'features'>; at: number }>()

export function rememberHealth(uuid: string, health: Pick<AgentHealth, 'features'> | null, now = Date.now()): void {
  if (health) known.set(uuid, { health: { features: health.features }, at: now })
  else known.delete(uuid)
}

/** True only when the agent reported the feature less than a minute ago. False means: ask it. */
export function rememberedFeature(uuid: string, feature: AgentFeature, now = Date.now()): boolean {
  const entry = known.get(uuid)
  if (!entry) return false
  if (now - entry.at >= FEATURE_MEMORY_MS || now < entry.at) {
    known.delete(uuid)
    return false
  }
  return hasFeature(entry.health, feature)
}
