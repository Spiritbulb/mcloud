// Object keys in the merchant B2 bucket. Store images are `<bucket>/<storeId>/<path…>/<file>`; the
// store id segment is what the upload routes (storefront /api/upload, web /api/mobile/upload) check
// the caller's access against, so a user can only write inside stores they can manage. Reach profile
// photos are personal, not a store's: `avatars/<userKey>/<file>`, written only by the avatar route for
// the signed-in user.

export const UPLOAD_BUCKETS = ['store-assets', 'product-images'] as const
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._() +-]{0,119}$/

export type ParsedUploadKey = { bucket: string; storeId: string; key: string }

/** Parse and validate an upload key, or return null. Never trusts the caller's path. */
export function parseUploadKey(raw: string | null): ParsedUploadKey | null {
    if (!raw || raw.length > 400) return null
    const parts = raw.split('/')
    if (parts.length < 3) return null // bucket / storeId / file at minimum
    const [bucket, storeId, ...rest] = parts
    if (!(UPLOAD_BUCKETS as readonly string[]).includes(bucket)) return null
    if (!UUID_RE.test(storeId)) return null
    for (const seg of rest) {
        if (seg === '.' || seg === '..' || seg.includes('..') || !SEGMENT_RE.test(seg)) return null
    }
    return { bucket, storeId: storeId.toLowerCase(), key: [bucket, storeId, ...rest].join('/') }
}

export const AVATAR_PREFIX = 'avatars'

/** Image types the mobile apps send, and the extension each is stored under. */
export const MOBILE_IMAGE_TYPES: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/heif': 'heif',
}

/** A user id as a key segment (ids can be legacy `auth0|…`). */
export function userKeySegment(userId: string): string {
    return `u${userId.replace(/[^A-Za-z0-9_-]/g, '_')}`.slice(0, 120)
}

/** Where a user's profile photo goes: `avatars/<userKey>/<tag>-avatar.<ext>`. */
export function avatarKey(userId: string, ext: string, tag: string): string {
    return `${AVATAR_PREFIX}/${userKeySegment(userId)}/${tag}-avatar.${ext}`
}

/** A key /api/media may serve: a store upload, or a profile photo. Never trusts the caller's path. */
export function parseMediaKey(raw: string | null): { key: string } | null {
    const store = parseUploadKey(raw)
    if (store) return { key: store.key }
    if (!raw || raw.length > 400) return null
    const parts = raw.split('/')
    if (parts.length !== 3 || parts[0] !== AVATAR_PREFIX) return null
    if (!parts.slice(1).every((seg) => !seg.includes('..') && SEGMENT_RE.test(seg))) return null
    return { key: raw }
}

/**
 * Video a Pro store may upload for its hero: mp4 or webm. The spec asks for 15 MB, but uploads pass
 * through a Vercel function, which refuses request bodies over 4.5 MB; 4 MB fits. Raising it needs
 * direct-to-bucket uploads (a presigned PUT and bucket CORS).
 */
export const VIDEO_TYPES = ['video/mp4', 'video/webm'] as const
export const MAX_VIDEO_BYTES = 4 * 1024 * 1024

const mimeOf = (contentType: string | null | undefined) => (contentType ?? '').split(';')[0].trim().toLowerCase()
const isVideo = (mime: string) => (VIDEO_TYPES as readonly string[]).includes(mime)

/** The most bytes an upload of this type may have. */
export function uploadLimit(contentType: string | null): number {
    return isVideo(mimeOf(contentType)) ? MAX_VIDEO_BYTES : MAX_UPLOAD_BYTES
}

/**
 * Raster images up to MAX_UPLOAD_BYTES, and, with `allowVideo` (the store is on Pro), mp4 or webm
 * up to MAX_VIDEO_BYTES. The client already enforces these; the server must too.
 */
export function checkUploadHeaders(
    contentType: string | null,
    contentLength: string | null,
    opts: { allowVideo?: boolean } = {},
):
    | { ok: true }
    | { ok: false; status: number; error: string } {
    const mime = mimeOf(contentType)
    const video = isVideo(mime)
    if (video && !opts.allowVideo) return { ok: false, status: 403, error: 'Video uploads need the Pro plan' }
    // SVG can carry script, and these files are served from a public origin: raster only.
    if (!video && (!/^image\/[a-z0-9.+-]+$/.test(mime) || mime === 'image/svg+xml')) {
        return { ok: false, status: 415, error: opts.allowVideo ? 'Only raster images, mp4 or webm' : 'Only raster image uploads are allowed' }
    }
    const len = Number(contentLength)
    if (!contentLength || !Number.isFinite(len) || len <= 0) {
        return { ok: false, status: 411, error: 'Content-Length required' }
    }
    if (len > uploadLimit(mime)) return { ok: false, status: 413, error: video ? 'Video too large (4 MB max)' : 'File too large (5 MB max)' }
    return { ok: true }
}

/**
 * The public URL of an uploaded object. `base` is B2_PUBLIC_URL when set (a CDN or the bucket's
 * friendly URL), otherwise the bucket's S3 path-style URL, which B2 serves to anyone for a
 * public bucket. Each key segment is encoded: file names keep spaces and brackets.
 */
export function publicObjectUrl(base: string, key: string): string {
    return `${base.replace(/\/+$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * `key` with `tag` in front of its file name (`…/products/<tag>-photo.jpg`), so every upload is a
 * new object: an object never changes once written, which lets /api/media cache it for good, and a
 * second `photo.jpg` cannot replace one a live page still shows. The name is shortened from the
 * front if needed to stay a valid segment, keeping the extension.
 */
export function uniqueUploadKey(key: string, tag: string): string {
    const parts = key.split('/')
    const file = parts.pop()!
    const room = 120 - tag.length - 1
    parts.push(`${tag}-${file.length > room ? file.slice(file.length - room).replace(/^[^A-Za-z0-9]+/, '') : file}`)
    return parts.join('/')
}

/** Content types /api/media will serve: what checkUploadHeaders let in (raster images, no SVG). */
export function isServableImageType(contentType: string | null | undefined): boolean {
    const mime = (contentType ?? '').split(';')[0].trim().toLowerCase()
    return /^image\/[a-z0-9.+-]+$/.test(mime) && mime !== 'image/svg+xml'
}

/** What /api/media serves: raster images, and the video types a Pro store may upload. */
export function isServableMediaType(contentType: string | null | undefined): boolean {
    return isServableImageType(contentType) || isVideo(mimeOf(contentType))
}

/**
 * One `Range: bytes=…` of a file `size` bytes long (video players ask for these). null: serve the
 * whole file (no header, another unit, or several ranges); 'invalid': answer 416.
 */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | 'invalid' {
    if (!header) return null
    const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
    if (!m) return null
    const [, a, b] = m
    if (a === '' && b === '') return 'invalid'
    if (a === '') {
        const n = Number(b)
        if (n === 0) return 'invalid'
        return { start: Math.max(0, size - n), end: size - 1 }
    }
    const start = Number(a)
    const end = b === '' ? size - 1 : Math.min(Number(b), size - 1)
    if (start >= size || end < start) return 'invalid'
    return { start, end }
}

/**
 * Cache headers for /api/media. Objects never change, so a whole file is cached for good; a
 * partial (206) answer is never stored, so no cache can hand a fragment to a request without a Range.
 */
export function mediaCacheHeaders(partial: boolean): Record<string, string> {
    if (partial) return { 'Cache-Control': 'no-store' }
    return { 'Cache-Control': 'public, max-age=31536000, immutable', 'CDN-Cache-Control': 'public, max-age=31536000, immutable' }
}
