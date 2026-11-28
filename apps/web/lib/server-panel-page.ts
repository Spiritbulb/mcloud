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
import { getAgentApi, isPanelEnabled } from './server-agent'
import type { AgentApi } from './server-agent/types'
import { publicIpv4 } from '@/app/(merchant)/org/[orgSlug]/(org)/servers/new/new-server-logic'

export type ServerPanel = {
  orgSlug: string
  uuid: string
  basePath: string
  ctx: PanelContext
  /** Null when UpCloud could not be reached; `loadError` says why. */
  server: UpcloudServerDetail | null
  loadError: string | null
  ip: string | undefined
  panelEnabled: boolean
  /** When this request was handled, in ms. Pages pass it on instead of reading the clock while rendering. */
  now: number
  /** Set only when the panel is on and the server is running, which is when the agent can answer. */
  api: AgentApi | null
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
  const panelEnabled = isPanelEnabled()
  const api = panelEnabled && server?.state === 'started' ? await getAgentApi({ uuid, ip }) : null
  return { orgSlug, uuid, basePath, ctx, server, loadError, ip, panelEnabled, now: Date.now(), api }
})
