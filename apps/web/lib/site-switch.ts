// apps/web/lib/site-switch.ts
// Staging <-> live links for platform admins. Client-safe: reads only NEXT_PUBLIC_* config.

export type Site = 'live' | 'staging'

const DEFAULT_ORIGINS: Record<Site, string> = {
  live: 'https://mcloud.co.ke',
  staging: 'https://staging.mcloud.co.ke',
}

export function siteOrigins(
  overrides: Partial<Record<Site, string | undefined>> = {
    live: process.env.NEXT_PUBLIC_LIVE_ORIGIN,
    staging: process.env.NEXT_PUBLIC_STAGING_ORIGIN,
  },
): Record<Site, string> {
  const pick = (site: Site) => (overrides[site]?.trim() || DEFAULT_ORIGINS[site]).replace(/\/+$/, '')
  return { live: pick('live'), staging: pick('staging') }
}

/** The site an admin can switch to from this deployment; null in local dev and previews. */
export function otherSite(env: { deployEnv?: string; vercelEnv?: string }): Site | null {
  if (env.deployEnv === 'staging') return 'live'
  if (env.vercelEnv === 'production') return 'staging'
  return null
}

/** Same path and query on `target`. Only the path, query and hash of `pathAndQuery` are kept. */
export function siteUrl(target: Site, pathAndQuery: string, origins: Record<Site, string> = siteOrigins()): string {
  const base = origins[target]
  const parsed = new URL(pathAndQuery || '/', 'http://placeholder.invalid')
  return `${base}${parsed.pathname}${parsed.search}${parsed.hash}`
}
