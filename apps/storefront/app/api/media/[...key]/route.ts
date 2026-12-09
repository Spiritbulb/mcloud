// @route-kind: public — serves merchant-uploaded store images and hero clips, which appear on public pages anyway
// GET /api/media/<bucket>/<storeId>/<path…>: an uploaded image from the private B2 bucket.
//
// TEMPORARY (2026-11) while the bucket cannot be made public; see @mcloud/merchant/b2. Objects never change
// (each upload gets a unique key), so responses are cached for a year by browsers and the CDN,
// and most views never reach this function.
//
// Only keys that /api/upload could have written (parseUploadKey) and only raster images, or the
// mp4/webm a Pro store uploads for its hero, are served. Video players ask for byte ranges, so a
// `Range` request gets a 206 with just those bytes. This is the settings app's origin, so the
// response is locked down: nosniff and a sandboxing CSP stop a file that is not really an image from running as a page.
import { NextRequest } from 'next/server'
import { b2Configured, getObject, headObject } from '@mcloud/merchant/b2'
import { isServableMediaType, parseMediaKey, parseRange } from '@mcloud/merchant/upload-key'

// next.config.ts sets the same CSP for /api/media (config headers win over a route's own).
const LOCKDOWN = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'self'",
}

function notFound() {
  return new Response('Not found', {
    status: 404,
    // Briefly: an object may appear moments after its URL is handed out.
    headers: { ...LOCKDOWN, 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=60' },
  })
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: segments } = await params
  let raw: string
  try {
    raw = segments.map((s) => decodeURIComponent(s)).join('/')
  } catch {
    return notFound()
  }
  const parsed = parseMediaKey(raw)
  if (!parsed) return notFound()
  if (!b2Configured()) return new Response('Unavailable', { status: 503, headers: LOCKDOWN })

  const rangeHeader = req.headers.get('range')
  let obj
  let range: { start: number; end: number } | null = null
  let total: number | undefined
  try {
    if (rangeHeader) {
      const head = await headObject(parsed.key)
      if (!head) return notFound()
      if (!isServableMediaType(head.contentType)) return notFound()
      total = head.bytes
      const r = parseRange(rangeHeader, head.bytes)
      if (r === 'invalid') {
        return new Response(null, { status: 416, headers: { ...LOCKDOWN, 'Content-Range': `bytes */${head.bytes}` } })
      }
      range = r
    }
    obj = await getObject(parsed.key, range ?? undefined)
  } catch (err) {
    const e = err as { name?: string; message?: string }
    console.error('[media] B2 get failed', e.name, e.message)
    return new Response('Unavailable', { status: 502, headers: { ...LOCKDOWN, 'Cache-Control': 'no-store' } })
  }
  if (!obj) return notFound()
  if (!isServableMediaType(obj.contentType)) {
    await obj.body.cancel().catch(() => {})
    return notFound()
  }

  const headers: Record<string, string> = {
    ...LOCKDOWN,
    'Content-Type': obj.contentType!,
    'Content-Disposition': 'inline',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'CDN-Cache-Control': 'public, max-age=31536000, immutable',
  }
  headers['Accept-Ranges'] = 'bytes'
  if (obj.bytes != null) headers['Content-Length'] = String(obj.bytes)
  if (obj.etag) headers.ETag = obj.etag
  if (range) {
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${obj.totalBytes ?? total}`
    return new Response(obj.body, { status: 206, headers })
  }
  return new Response(obj.body, { headers })
}
