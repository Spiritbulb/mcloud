// apps/web/lib/server-panel-page.ts
// What every server panel page needs, loaded once per request: the person, their access, the live
// UpCloud record and (when the panel is on) the agent. Pages call this themselves instead of trusting
// the layout: a layout does not guard a page that is rendered or refreshed on its own.
import 'server-only'
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { getServerDetail, type UpcloudServerDetail } from './upcloud'
import { loadPanelContext, type PanelContext } from './server-panel-access'
import { getAgentApi, getPanelAvailability } from './server-agent'
import type { PanelAvailability } from './server-agent/enrolment-logic'
import { AgentError, type AgentApi, type AgentHealth } from './server-agent/types'
import { publicIpv4 } from './new-server-logic'

export type ServerPanel = {
  orgSlug: string
  uuid: string
  basePath: string
  ctx: PanelContext
  /** Null when UpCloud could not be reached; `loadError` says why. */
  server: UpcloudServerDetail | null
  loadError: string | null
  ip: string | undefined
  /** Whether the agent is enrolled (`on`), still being installed, or not part of this server. */
  panelState: PanelAvailability
  panelEnabled: boolean
  /** When this request was handled, in ms. Pages pass it on instead of reading the clock while rendering. */
  now: number
  /** Set only when the panel is on, the server is running and the agent answered its health check. */
  api: AgentApi | null
  /** The agent's health reply, fetched once per request; null when there is no agent to ask or it failed. */
  health: AgentHealth | null
  /** Customer-safe reason the agent could not be reached, when it should have been. */
  agentError: string | null
}

export const loadServerPanel = cache(async (orgSlug: string, uuid: string): Promise<ServerPanel> => {
  const session = await getSession()
  const basePath = `/org/${orgSlug}/servers/${uuid}`
  if (!session?.user) redirect(loginUrlWithReturn(basePath))
  const ctx = await loadPanelContext(orgSlug, uuid, session.user.id)
  if (!ctx) notFound()

  let server: UpcloudServerDetail | null = null
  let loadError: string | null = null
  try {
    server = await getServerDetail(uuid)
  } catch (e) {
    loadError = e instanceof Error ? e.message : 'Failed to load this server'
  }

  const ip = server ? publicIpv4(server) : undefined
  const panelState = await getPanelAvailability(uuid)
  let api: AgentApi | null = null
  let health: AgentHealth | null = null
  let agentError: string | null = null
  if (panelState === 'on' && server?.state === 'started') {
    try {
      const candidate = await getAgentApi({ uuid, ip })
      health = await candidate.health()
      api = candidate
    } catch (e) {
      agentError = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
  }
  return { orgSlug, uuid, basePath, ctx, server, loadError, ip, panelState, panelEnabled: panelState === 'on', now: Date.now(), api, health, agentError }
})
