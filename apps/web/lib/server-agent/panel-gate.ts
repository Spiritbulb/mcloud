// apps/web/lib/server-agent/panel-gate.ts
// Which sections a server's panel shows, and where each one's data comes from. Pure: the loader
// passes in the agent's health reply and whether this deployment is a preview.
//
// `live` sections talk to the agent. `sample` sections are screens the agent cannot back yet, shown
// on sample data so the panel's design can be seen ahead of the agent; they appear only in a preview
// (staging on reverb, or the mock agent), never on the live site. `null` hides the section.
import { hasFeature } from '@mcloud/agent-protocol/features'
import type { ShellNavItem, ShellNavSection } from '@mcloud/ui/kit/nav-logic'
import type { AgentHealth } from './types'

export type SectionSource = 'live' | 'sample'

export type PanelSources = {
  apps: SectionSource | null
  domains: SectionSource | null
  firewall: SectionSource | null
  metrics: SectionSource | null
  logs: SectionSource | null
  console: SectionSource | null
  backups: SectionSource | null
  /** Rename and resize on the Settings page. */
  serverSettings: SectionSource | null
}

export type SectionId = 'overview' | 'metrics' | 'logs' | 'console' | 'apps' | 'domains' | 'firewall' | 'backups' | 'settings'

export function panelSources(input: { panelEnabled: boolean; health: AgentHealth | null; preview: boolean }): PanelSources {
  const { panelEnabled, health, preview } = input
  const sample: SectionSource | null = preview ? 'sample' : null
  const liveOr = (live: boolean) => (live ? 'live' : sample)
  return {
    // Unknown health (stopped server, unreachable agent) keeps Apps: its page says why it is empty.
    apps: panelEnabled && (health === null || hasFeature(health, 'containers') || hasFeature(health, 'apps')) ? 'live' : null,
    domains: liveOr(hasFeature(health, 'domains')),
    firewall: liveOr(hasFeature(health, 'firewall')),
    metrics: sample,
    logs: sample,
    console: sample,
    backups: sample,
    serverSettings: sample,
  }
}

export function sectionPath(basePath: string, id: SectionId): string {
  return id === 'overview' ? basePath : `${basePath}/${id}`
}

const META: Record<SectionId, { label: string; icon: string }> = {
  overview: { label: 'Overview', icon: 'dashboard' },
  metrics: { label: 'Metrics', icon: 'monitoring' },
  logs: { label: 'Logs', icon: 'receipt_long' },
  console: { label: 'Console', icon: 'terminal' },
  apps: { label: 'Apps', icon: 'deployed_code' },
  domains: { label: 'Domains', icon: 'language' },
  firewall: { label: 'Firewall', icon: 'shield' },
  backups: { label: 'Backups', icon: 'backup' },
  settings: { label: 'Settings', icon: 'settings' },
}

export function sectionLabel(id: SectionId): string {
  return META[id].label
}

/** The sidebar: grouped, sample sections badged, hidden ones and empty groups left out. */
export function serverNav(basePath: string, s: PanelSources): ShellNavSection[] {
  const item = (id: SectionId, source: SectionSource | null = 'live'): ShellNavItem[] =>
    source === null ? [] : [{ id, ...META[id], href: sectionPath(basePath, id), ...(source === 'sample' ? { badge: 'Sample' } : {}) }]
  const groups: ShellNavSection[] = [
    { id: 'server', items: [...item('overview'), ...item('metrics', s.metrics), ...item('logs', s.logs), ...item('console', s.console)] },
    { id: 'apps', label: 'Apps', items: [...item('apps', s.apps), ...item('domains', s.domains)] },
    { id: 'protect', label: 'Protect', items: [...item('firewall', s.firewall), ...item('backups', s.backups)] },
    { id: 'manage', label: 'Manage', items: item('settings') },
  ]
  return groups.filter((g) => g.items.length > 0)
}
