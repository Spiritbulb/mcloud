import { randomBytes } from 'node:crypto'
import { findPlan, findTemplate, planLimits, ZONE_ID } from './catalog.ts'
import type { Plan, Template } from './catalog.ts'
import { ApiError } from './errors.ts'
import { instanceName } from './map.ts'
import type { LxdInstance, Pending } from './lxd-types.ts'

export type CreateSpec = {
  title: string
  hostname: string
  plan: Plan
  template: Template
  sizeGb: number
  sshKeys: string[]
  userData?: string
  labels: Record<string, string>
}

const MIN_GB = 10
const MAX_GB = 50
const MAX_USER_DATA_BYTES = 64 * 1024
const MERGE = 'list(append)+dict(recurse_array)'

// Same rule as isValidHostname in apps/web new-server-logic.ts.
const HOSTNAME = /^(?=.{1,128}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i

function invalid(message: string): ApiError {
  return new ApiError(400, 'INVALID_REQUEST', message)
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

export function parseCreate(body: unknown): CreateSpec {
  const server = obj(obj(body)?.server)
  if (!server) throw invalid('server is required')

  const title = server.title
  if (typeof title !== 'string' || !title.trim()) throw invalid('title is required')

  const hostname = server.hostname
  if (typeof hostname !== 'string' || !HOSTNAME.test(hostname)) throw invalid('hostname is invalid')

  if (server.zone !== ZONE_ID) throw invalid(`zone must be ${ZONE_ID}`)

  const plan = typeof server.plan === 'string' ? findPlan(server.plan) : undefined
  if (!plan) throw invalid('plan is unknown')

  const devices = obj(server.storage_devices)?.storage_device
  if (!Array.isArray(devices) || devices.length !== 1) throw invalid('storage_devices.storage_device must contain exactly one device')
  const device = obj(devices[0])
  if (!device) throw invalid('storage_devices.storage_device[0] is invalid')
  if (device.action !== 'clone') throw invalid('storage_device action must be clone')
  const template = typeof device.storage === 'string' ? findTemplate(device.storage) : undefined
  if (!template) throw invalid('storage_device storage is not a known template')
  const size = device.size
  if (typeof size !== 'number' || !Number.isInteger(size) || size < MIN_GB || size > MAX_GB) {
    throw invalid(`storage_device size must be an integer from ${MIN_GB} to ${MAX_GB} GB`)
  }

  const keys = obj(obj(server.login_user)?.ssh_keys)?.ssh_key
  const sshKeys = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string' && k.trim() !== '') : []
  if (sshKeys.some(k => /[\r\n]/.test(k))) throw invalid('login_user.ssh_keys.ssh_key must not contain line breaks')

  const userData = server.user_data
  if (userData !== undefined && (typeof userData !== 'string' || Buffer.byteLength(userData) > MAX_USER_DATA_BYTES)) {
    throw invalid('user_data must be a string of at most 64 KB')
  }

  return { title: title.trim(), hostname, plan, template, sizeGb: size, sshKeys, userData, labels: parseLabels(server.labels) }
}

// UpCloud's shape: { label: [{ key, value }] }. The platform tags each VM with its row id.
function parseLabels(raw: unknown): Record<string, string> {
  if (raw === undefined) return {}
  const list = obj(raw)?.label
  if (!Array.isArray(list) || list.length > 20) throw invalid('labels must be { label: [{ key, value }] } with at most 20 labels')
  const out: Record<string, string> = {}
  for (const l of list) {
    const e = obj(l)
    if (!e || typeof e.key !== 'string' || typeof e.value !== 'string' || !e.key || e.key.length > 255 || e.value.length > 255) {
      throw invalid('labels must be { label: [{ key, value }] } with string keys and values')
    }
    out[e.key] = e.value
  }
  return out
}

function memoryMiB(value: string | undefined): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(MiB|GiB|MB|GB)\s*$/i.exec(value ?? '')
  if (!m) return 0
  const n = Number(m[1])
  return m[2].toUpperCase().startsWith('G') ? n * 1024 : n
}

export function assertCapacity(managed: LxdInstance[], pending: Pending[], plan: Plan, maxMiB: number): void {
  const known = new Set(managed.map(i => i.config['user.upcloud.uuid']))
  let total = managed.reduce((sum, i) => sum + memoryMiB(i.config['limits.memory']), 0)
  for (const p of pending) {
    if (p.failed || known.has(p.uuid)) continue
    total += findPlan(p.plan)?.memory_amount ?? 0
  }
  const wanted = planLimits(plan).memoryMiB
  if (total + wanted > maxMiB) {
    throw new ApiError(409, 'INSUFFICIENT_RESOURCES', `Not enough memory on the host: ${total} MiB in use, ${wanted} MiB requested, limit ${maxMiB} MiB`)
  }
}

function quote(s: string): string {
  return JSON.stringify(s)
}

function standInConfig(hostname: string, sshKeys: string[], merge: boolean): string {
  const lines = ['#cloud-config', `hostname: ${quote(hostname)}`, 'manage_etc_hosts: true', 'disable_root: false']
  if (sshKeys.length) {
    lines.push('ssh_authorized_keys:')
    for (const k of sshKeys) lines.push(`  - ${quote(k)}`)
  }
  if (merge) lines.push(`merge_how: ${MERGE}`)
  return lines.join('\n') + '\n'
}

// With the platform's user_data this is a MIME multipart: the stand-in's own config, then the
// platform's verbatim, merged so both runcmd/write_files/packages lists survive.
export function cloudInit(hostname: string, sshKeys: string[], userData?: string): string {
  if (userData === undefined) return standInConfig(hostname, sshKeys, false)
  let boundary: string
  do boundary = `mcloud-${randomBytes(12).toString('hex')}`
  while (userData.includes(boundary))
  const part = (body: string) =>
    `--${boundary}\nContent-Type: text/cloud-config; charset="utf-8"\nMerge-Type: ${MERGE}+str()\n\n${body}\n`
  return [
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    'MIME-Version: 1.0',
    '',
    part(standInConfig(hostname, sshKeys, true)) + part(userData) + `--${boundary}--`,
    '',
  ].join('\n')
}

export function instanceRequest(uuid: string, spec: CreateSpec): object {
  const limits = planLimits(spec.plan)
  return {
    name: instanceName(uuid),
    type: 'virtual-machine',
    source: 'server' in spec.template.image ? { type: 'image', mode: 'pull', ...spec.template.image } : { type: 'image', alias: spec.template.image.alias },
    config: {
      'limits.cpu': limits.cpu,
      'limits.memory': `${limits.memoryMiB}MiB`,
      'cloud-init.user-data': cloudInit(spec.hostname, spec.sshKeys, spec.userData),
      'user.upcloud.uuid': uuid,
      'user.upcloud.title': spec.title,
      'user.upcloud.hostname': spec.hostname,
      'user.upcloud.zone': ZONE_ID,
      'user.upcloud.plan': spec.plan.name,
      'user.upcloud.labels': JSON.stringify(spec.labels),
    },
    devices: {
      root: { type: 'disk', path: '/', pool: 'default', size: `${spec.sizeGb}GiB` },
      eth0: { type: 'nic', network: 'lxdbr0', name: 'eth0' },
    },
  }
}
