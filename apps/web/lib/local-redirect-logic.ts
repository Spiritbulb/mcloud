// Same-site redirect targets as relative paths. Behind Dokploy (staging) a route handler's
// request.url and nextUrl.origin carry the container's bind address (https://0.0.0.0:3000), so
// redirects built from them send the browser nowhere. A relative Location keeps the browser on
// whatever host it asked, on Vercel and Dokploy alike.

const BASE = 'http://local.invalid'

/** `path` (plus `params`) as a path on this site; anything that would leave the site becomes `/`. */
export function localPath(path: string, params?: Record<string, string>): string {
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return '/'
  const url = new URL(path, BASE)
  if (url.origin !== BASE) return '/'
  for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v)
  return url.pathname + url.search + url.hash
}
