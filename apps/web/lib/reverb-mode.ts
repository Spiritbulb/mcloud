// apps/web/lib/reverb-mode.ts
// Decides whether UpCloud calls go to the reverb test stand-in
// (tools/reverb-upcloud) instead of the real API. Reverb is only ever allowed
// under `next dev` or on staging, so a copied env can never point the live
// site or a Vercel preview at test servers.

export const UPCLOUD_DEFAULT_BASE = 'https://api.upcloud.com/1.3'

export type ReverbEnv = {
  base?: string
  nodeEnv?: string
  deployEnv?: string
  orgs?: string
}

export function readReverbEnv(): ReverbEnv {
  return {
    base: process.env.UPCLOUD_API_BASE,
    nodeEnv: process.env.NODE_ENV,
    deployEnv: process.env.NEXT_PUBLIC_DEPLOY_ENV,
    orgs: process.env.REVERB_UPCLOUD_ORGS,
  }
}

function normalized(base: string | undefined): string | null {
  const b = base?.trim().replace(/\/+$/, '')
  return b && b !== UPCLOUD_DEFAULT_BASE ? b : null
}

export function upcloudBase(env: ReverbEnv = readReverbEnv()): string {
  const custom = normalized(env.base)
  if (!custom) return UPCLOUD_DEFAULT_BASE
  if (env.nodeEnv !== 'development' && env.deployEnv !== 'staging') {
    throw new Error('UPCLOUD_API_BASE is set, but reverb is only allowed in next dev or on staging')
  }
  return custom
}

export function isReverbUpcloud(env: ReverbEnv = readReverbEnv()): boolean {
  return upcloudBase(env) !== UPCLOUD_DEFAULT_BASE
}

export function reverbOrgAllowed(orgSlug: string, env: ReverbEnv = readReverbEnv()): boolean {
  const allowed = (env.orgs ?? 'spiritb').split(',').map((s) => s.trim()).filter(Boolean)
  return orgSlug !== '' && allowed.includes(orgSlug)
}
