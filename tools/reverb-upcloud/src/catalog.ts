/** A remote simplestreams image, or (no server) an image already in reverb's LXD image store. */
export type ImageSource = { server: string; protocol: 'simplestreams'; alias: string } | { alias: string }

export type Plan = {
  name: string
  core_number: number
  memory_amount: number
  storage_size: number
  storage_tier: string
  public_traffic_out: number
  zones: { zone: string[] }
}

export type Template = {
  uuid: string
  title: string
  os: string
  type: 'template'
  zone: string
  state: 'online'
  image: ImageSource
}

export const ZONE_ID = 'nl-ams1'

export const ZONES = [{ id: ZONE_ID, description: 'Reverb test host', public: 'yes' }]

function plan(name: string, cores: number, memoryMiB: number, storage: number, traffic: number, tier: string): Plan {
  return {
    name,
    core_number: cores,
    memory_amount: memoryMiB,
    storage_size: storage,
    storage_tier: tier,
    public_traffic_out: traffic,
    zones: { zone: [ZONE_ID] },
  }
}

// storage_size / public_traffic_out are plausible values, not verified UpCloud figures.
export const PLANS: Plan[] = [
  plan('STARTER-1xCPU-1GB', 1, 1024, 25, 1024, 'maxiops'),
  plan('STARTER-1xCPU-2GB', 1, 2048, 50, 1024, 'maxiops'),
  plan('STARTER-2xCPU-2GB', 2, 2048, 50, 1024, 'maxiops'),
  plan('PREMIUM-1xCPU-1GB', 1, 1024, 25, 1024, 'maxiops'),
  plan('PREMIUM-1xCPU-2GB', 1, 2048, 50, 1024, 'maxiops'),
  plan('PREMIUM-2xCPU-2GB', 2, 2048, 50, 1024, 'maxiops'),
]

const UBUNTU = 'https://cloud-images.ubuntu.com/releases'
const CANONICAL = 'https://images.lxd.canonical.com'

function template(uuid: string, title: string, os: string, server: string, alias: string): Template {
  return { uuid, title, os, type: 'template', zone: ZONE_ID, state: 'online', image: { server, protocol: 'simplestreams', alias } }
}

/**
 * Built on reverb by images/build-panel-image.sh: Ubuntu 24.04 with Docker and the panel agent
 * installed, so a new server only has to start the agent. Always listed; launching it before the
 * image is built fails with LXD's "image not found".
 */
export const PANEL_TEMPLATE_UUID = 'e1d5b0a4-7c62-4f39-8a1e-5b9c3d7f2a04'

export const TEMPLATES: Template[] = [
  template('7f3c2a1e-5b84-4d6a-9c10-2e8a4b6d1f01', 'Ubuntu Server 24.04 LTS (Noble Numbat)', 'ubuntu', UBUNTU, '24.04'),
  template('0b9d6e42-3a17-4f58-8e2c-6d5c1a9b7f02', 'Ubuntu Server 22.04 LTS (Jammy Jellyfish)', 'ubuntu', UBUNTU, '22.04'),
  template('c4a81d97-6e20-4b3f-a5d9-1f7e3c8b2a03', 'Debian GNU/Linux 12 (Bookworm)', 'debian', CANONICAL, 'debian/12/cloud'),
  { uuid: PANEL_TEMPLATE_UUID, title: 'Ubuntu Server 24.04 LTS with Menengai panel', os: 'ubuntu', type: 'template', zone: ZONE_ID, state: 'online', image: { alias: 'mcloud-ubuntu-24.04-panel' } },
]

export function findPlan(name: string): Plan | undefined {
  return PLANS.find(p => p.name === name)
}

export function findTemplate(uuid: string): Template | undefined {
  return TEMPLATES.find(t => t.uuid === uuid)
}

export function planLimits(plan: Plan): { cpu: string; memoryMiB: number } {
  return { cpu: String(plan.core_number), memoryMiB: plan.memory_amount }
}
