// apps/web/lib/server-agent/pending-logic.ts
// How the panel's container list looks while an action is on its way: the row says what is
// happening ("Stopping…") from the moment it is pressed until the platform has the agent's answer
// and the fresh list is on screen. Used with React's useOptimistic, which drops these changes by
// itself when the action ends, so a failed action puts the row back as it was.
import type { AgentContainer, ContainerAction } from './types'

export type PendingAction = { name: string; action: ContainerAction }

/** A container as the list shows it; `pending` is set while an action on it is on its way. */
export type ShownContainer = AgentContainer & { pending?: ContainerAction }

export function withPending(containers: readonly ShownContainer[], p: PendingAction): ShownContainer[] {
  return containers.map((c) => (c.name === p.name ? { ...c, pending: p.action } : c))
}

export function pendingLabel(action: ContainerAction): string {
  switch (action) {
    case 'start': return 'Starting…'
    case 'stop': return 'Stopping…'
    case 'restart': return 'Restarting…'
    case 'remove': return 'Removing…'
  }
}
