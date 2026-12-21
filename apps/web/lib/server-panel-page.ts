// apps/web/lib/server-panel-page.ts
// What every server panel page needs, loaded once per request: the person, their access, the live
// UpCloud record and (when the panel is on) the agent. Own servers (kind 'own') have no UpCloud
// record: their facts come from the agent's health answer and their state from its heartbeat. Pages call this themselves instead of trusting
// the layout: a layout does not guard a page that is rendered or refreshed on its own.
import 'server-only'
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { after } from 'next/server'
import { getServerDetail, type UpcloudServerDetail } from './upcloud'
import { loadPanelContext, type PanelContext } from './server-panel-access'
import { agentMode, getAgentApi, getPanelAvailability } from './server-agent'
import { showUnavailableNotice, type PanelAvailability } from './server-agent/enrolment-logic'
import { agentInstallConfig } from './server-agent/agent-cloud-init'
import { AgentError, type AgentApi, type AgentHealth } from './server-agent/types'
import { rememberHealth } from './server-agent/feature-memory'
import { publicIpv4 } from './new-server-logic'
import { getAgentRecord } from './server-agent/enrolment-db'
import { agentLiveness, livenessMessage, type AgentLiveness } from './server-agent/heartbeat-logic'
import { panelSources, type PanelSources } from './server-agent/panel-gate'
import { isReverbUpcloud } from './reverb-mode'
import { getServerKind, syncServerCache, type ServerKind } from './servers-db'
import { ownServerDetail, ownServerOnline } from './own-server-logic'

export type ServerPanel = {
  orgSlug: string
  uuid: string
  basePath: string
  ctx: PanelContext
  /** 'own' for a machine the person already runs: no power, billing, resize or delete. */
  kind: ServerKind
  /** Null when UpCloud could not be reached; `loadError` says why. */
  server: UpcloudServerDetail | null
  loadError: string | null
  ip: string | undefined
  /** Whether the agent is enrolled (`on`), still being installed, or not part of this server. */
  panelState: PanelAvailability
  panelEnabled: boolean
  /** Say "the panel isn't available" only when the platform could have installed an agent. */
  showPanelUnavailable: boolean
  /** When this request was handled, in ms. Pages pass it on instead of reading the clock while rendering. */
  now: number
  /** Set only when the panel is on, the server is running and the agent answered its health check. */
  api: AgentApi | null
  /** The agent's health reply, fetched once per request; null when there is no agent to ask or it failed. */
  health: AgentHealth | null
  /** Customer-safe reason the agent could not be reached, when it should have been. */
  agentError: string | null
  /** Whether the agent is alive, from the health check and its heartbeat; null when there is no agent. */
  liveness: AgentLiveness | null
  /** Says which problem it is (dead agent or blocked port), or null. */
  livenessNote: string | null
  /** The version the agent last reported. */
  agentVersion: string | null
  /** A preview deployment (staging on reverb, or the mock agent): sample sections are shown. Never the live site. */
  preview: boolean
  /** Which sections the panel shows and whether each is live or sample. The sidebar and every page read this. */
  sources: PanelSources
}

/** The layout waits on the health check, so an unreachable agent must not hold the page for 15 s. */
const HEALTH_TIMEOUT_MS = 5_000

export const loadServerPanel = cache(async (orgSlug: string, uuid: string): Promise<ServerPanel> => {
  const session = await getSession()
  const basePath = `/org/${orgSlug}/servers/${uuid}`
  if (!session?.user) redirect(loginUrlWithReturn(basePath))
  const ctx = await loadPanelContext(orgSlug, uuid, session.user.id)
  if (!ctx) notFound()

  const now = Date.now()
  const row = await getServerKind(uuid)
  const kind: ServerKind = row?.kind ?? 'cloud'
  let server: UpcloudServerDetail | null = null
  let loadError: string | null = null
  // An own server's uuid is not an UpCloud uuid, so UpCloud is never asked about it.
  const rec = kind === 'own' ? await getAgentRecord(uuid) : null
  const online = kind === 'own' && ownServerOnline(rec?.lastSeenAt ?? null, now)
  if (kind === 'cloud') {
    try {
      server = await getServerDetail(uuid)
      // Keep the servers list's cached copy (state, IP) current with what this page just saw.
      const seen = server
      after(() => syncServerCache([seen]))
    } catch (e) {
      loadError = e instanceof Error ? e.message : 'Failed to load this server'
    }
  }

  const panelState = await getPanelAvailability(uuid)
  const running = kind === 'own' ? online : server?.state === 'started'
  let api: AgentApi | null = null
  let health: AgentHealth | null = null
  let agentError: string | null = null
  if (panelState === 'on' && running) {
    try {
      const candidate = await getAgentApi({ uuid })
      health = await candidate.health({ timeoutMs: HEALTH_TIMEOUT_MS })
      api = candidate
    } catch (e) {
      agentError = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
    rememberHealth(uuid, health)
  }
  if (kind === 'own' && row) server = ownServerDetail({ upcloud_uuid: uuid, title: row.title }, health, online || health !== null)
  const ip = server ? publicIpv4(server) : undefined

  let liveness: AgentLiveness | null = null
  let livenessNote: string | null = null
  let agentVersion: string | null = health?.version ?? null
  if (panelState === 'on' && agentMode() !== 'mock') {
    const r = rec ?? (await getAgentRecord(uuid))
    agentVersion = health?.version ?? r.version
    // An own server is never "stopped" on purpose: when its agent is quiet, say so.
    const serverState = kind === 'own' ? 'started' : server?.state
    liveness = agentLiveness({ serverState, lastSeenAt: r.lastSeenAt, healthOk: health !== null, now })
    livenessNote = livenessMessage(liveness, r.lastSeenAt, now)
    if (kind === 'own' && !health && !agentError) agentError = 'This server is offline.'
  }
  const preview = agentMode() === 'mock' || isReverbUpcloud()
  const installConfigured = agentMode() === 'mock' || agentInstallConfig(process.env) !== null
  return {
    orgSlug, uuid, basePath, ctx, kind, server, loadError, ip, panelState,
    panelEnabled: panelState === 'on',
    showPanelUnavailable: showUnavailableNotice(panelState, installConfigured),
    now, api, health, agentError, liveness, livenessNote, agentVersion,
    preview, sources: panelSources({ panelEnabled: panelState === 'on', health, preview }),
  }
})
