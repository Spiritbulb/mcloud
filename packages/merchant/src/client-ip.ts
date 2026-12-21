// The caller's IP, as every rate limit and log in both apps reads it: the first hop of
// x-forwarded-for, else x-real-ip. One copy so a change of proxy (Vercel, or Cloudflare and
// Traefik on staging) is made once. The first hop is only as trustworthy as the edge in front:
// it must overwrite x-forwarded-for, not append to what the client sent.

type HeaderReader = { get(name: string): string | null }

/** The forwarded IP, or null when no proxy header says. */
export function forwardedIp(headers: HeaderReader): string | null {
    return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip')?.trim() || null
}

/** The forwarded IP, or 'unknown' (one shared bucket) when there is none. */
export function clientIp(headers: HeaderReader): string {
    return forwardedIp(headers) ?? 'unknown'
}
