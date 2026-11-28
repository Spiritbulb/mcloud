export type LxdInstance = {
  name: string
  status: string
  config: Record<string, string>
  state?: {
    network?: Record<string, { addresses: { family: string; address: string; scope: string }[] }>
  } | null
}

export type UpcloudServer = {
  uuid: string
  title: string
  hostname: string
  state: 'started' | 'stopped' | 'maintenance' | 'error'
  zone: string
  plan: string
  core_number: string
  memory_amount: string
  tags?: { tag: string[] }
  ip_addresses?: { ip_address: { address: string; family: string; access: string }[] }
}

export type Pending = {
  uuid: string
  title: string
  hostname: string
  zone: string
  plan: string
  failed?: string
}
