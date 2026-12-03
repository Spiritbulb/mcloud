// apps/web/lib/server-agent/heartbeat-logic.ts
// What the agent's heartbeat tells the panel. Pure.

export type AgentLiveness = 'stopped' | 'ok' | 'unreachable' | 'silent'

/** An agent that checked in within this window is alive. */
export const SILENT_AFTER_MS = 3 * 60_000

/**
 * stopped: the server is not running. ok: the health check answered. unreachable: the agent checked
 * in recently but did not answer through the relay. silent: no recent heartbeat either.
 */
export function agentLiveness(i: { serverState: string | undefined; lastSeenAt: string | null; healthOk: boolean; now: number }): AgentLiveness {
  if (i.serverState !== 'started') return 'stopped'
  if (i.healthOk) return 'ok'
  if (i.lastSeenAt && i.now - Date.parse(i.lastSeenAt) <= SILENT_AFTER_MS) return 'unreachable'
  return 'silent'
}

/** A message for the person, or null when there is nothing to say. */
export function livenessMessage(l: AgentLiveness, lastSeenAt: string | null, now: number): string | null {
  if (l === 'unreachable') {
    return "The panel agent is checking in, but it isn't answering the panel right now. It may be reconnecting; try again in a minute."
  }
  if (l === 'silent') {
    if (!lastSeenAt) return "The panel agent hasn't checked in yet."
    const minutes = Math.max(1, Math.round((now - Date.parse(lastSeenAt)) / 60_000))
    return `The panel agent hasn't checked in for ${minutes} minute${minutes === 1 ? '' : 's'}.`
  }
  return null
}
