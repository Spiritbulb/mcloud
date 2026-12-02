import { findPlan, planLimits } from './catalog.ts'
import type { LxdInstance, Pending, UpcloudServer } from './lxd-types.ts'

export type { LxdInstance, Pending, UpcloudServer }

export function isManaged(i: LxdInstance): boolean {
  return Boolean(i.config['user.upcloud.uuid'])
}

export function instanceName(uuid: string): string {
  return `up-${uuid.replace(/-/g, '').slice(0, 8)}`
}

function mapState(status: string, busy: boolean): UpcloudServer['state'] {
  if (busy) return 'maintenance'
  switch (status) {
    case 'Running': return 'started'
    case 'Stopped': return 'stopped'
    case 'Starting':
    case 'Stopping': return 'maintenance'
    default: return 'error'
  }
}

// Interfaces that software inside the guest creates (Docker, libvirt, CNI, VPNs). Their addresses
// are private to the VM, so they are never the server's address. On real UpCloud the platform
// reports only the NICs it attached; here LXD lists every guest interface.
const GUEST_VIRTUAL_NIC = /^(lo$|docker|br-|veth|virbr|cni|flannel|cali|vxlan|lxc|lxd|tun|tap|wg|tailscale|zt)/

function addresses(i: LxdInstance): { address: string; family: string; access: string }[] {
  const out: { address: string; family: string; access: string }[] = []
  for (const [nic, net] of Object.entries(i.state?.network ?? {})) {
    if (GUEST_VIRTUAL_NIC.test(nic)) continue
    for (const a of net.addresses) {
      if (a.family === 'inet' && a.scope === 'global') out.push({ address: a.address, family: 'IPv4', access: 'public' })
    }
  }
  return out
}

function labelList(labels: Record<string, string> | undefined): { label: { key: string; value: string }[] } {
  return { label: Object.entries(labels ?? {}).map(([key, value]) => ({ key, value })) }
}

function storedLabels(raw: string | undefined): Record<string, string> {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch {
    return {}
  }
}

export function toServer(i: LxdInstance, busy: boolean): UpcloudServer {
  const c = i.config
  const plan = c['user.upcloud.plan'] ?? ''
  const known = findPlan(plan)
  return {
    uuid: c['user.upcloud.uuid'] ?? '',
    title: c['user.upcloud.title'] ?? '',
    hostname: c['user.upcloud.hostname'] ?? '',
    state: mapState(i.status, busy),
    zone: c['user.upcloud.zone'] ?? '',
    plan,
    core_number: known ? String(known.core_number) : (c['limits.cpu'] ?? '0'),
    memory_amount: known ? String(planLimits(known).memoryMiB) : (c['limits.memory'] ?? '0'),
    labels: labelList(storedLabels(c['user.upcloud.labels'])),
    ip_addresses: { ip_address: addresses(i) },
  }
}

export function pendingToServer(p: Pending): UpcloudServer {
  const known = findPlan(p.plan)
  return {
    uuid: p.uuid,
    title: p.title,
    hostname: p.hostname,
    state: p.failed ? 'error' : 'maintenance',
    zone: p.zone,
    plan: p.plan,
    core_number: known ? String(known.core_number) : '0',
    memory_amount: known ? String(planLimits(known).memoryMiB) : '0',
    labels: labelList(p.labels),
    ip_addresses: { ip_address: [] },
  }
}
