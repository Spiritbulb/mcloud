// Merchant uploads (logos, product, gallery and editor images, mobile uploads, Reach avatars) live in
// a Backblaze B2 bucket, written over B2's S3-compatible API. Same client setup as Nuru
// (apps/nuru/lib/files), but a separate bucket and key. Server-only: it holds the bucket's key. Used
// by the storefront (/api/upload, /api/media) and web (the mobile upload routes).
//
// TEMPORARY (2026-11): the bucket is private until it can be made public, so images are served
// through the storefront's /api/media/<key> (apps/storefront/app/api/media/[...key]/route.ts). Once
// the bucket is public, set B2_PUBLIC_URL and new uploads link to B2 directly; /api/media stays for
// URLs already saved.
// Env (both apps): B2_ENDPOINT, B2_REGION, B2_BUCKET, B2_KEY_ID, B2_APPLICATION_KEY, optional B2_PUBLIC_URL.
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { storefrontOrigin } from './storefront-url'
import { publicObjectUrl } from './upload-key'

let cached: S3Client | undefined

function client(): S3Client {
    return (cached ??= new S3Client({
        endpoint: process.env.B2_ENDPOINT,
        region: process.env.B2_REGION,
        forcePathStyle: true,
        // B2 rejects the SDK's default flexible checksums on PutObject.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        credentials: { accessKeyId: process.env.B2_KEY_ID!, secretAccessKey: process.env.B2_APPLICATION_KEY! },
    }))
}

const bucket = () => process.env.B2_BUCKET!

export function b2Configured(): boolean {
    return !!(process.env.B2_ENDPOINT && process.env.B2_REGION && process.env.B2_BUCKET
        && process.env.B2_KEY_ID && process.env.B2_APPLICATION_KEY)
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await client().send(new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength: body.byteLength,
        // Keys are unique per upload (uniqueUploadKey), so an object never changes.
        CacheControl: 'public, max-age=31536000, immutable',
    }))
}

/**
 * The URL saved for an uploaded object: B2 directly when B2_PUBLIC_URL is set (public bucket),
 * otherwise the storefront's /api/media proxy on `origin` (default: the storefront's own origin, which
 * is what web must use, since web has no /api/media).
 */
export function objectUrl(key: string, origin: string = storefrontOrigin()): string {
    return publicObjectUrl(process.env.B2_PUBLIC_URL || `${origin}/api/media`, key)
}

export type StoredObject = {
    body: ReadableStream
    contentType: string | undefined
    /** Bytes in this response (the range's length when a range was asked for). */
    bytes: number | undefined
    etag: string | undefined
    /** The whole object's size, from Content-Range, when a range was asked for. */
    totalBytes?: number
}

/** The object (or the bytes `range` names, inclusive), or null when it does not exist. */
export async function getObject(key: string, range?: { start: number; end: number }): Promise<StoredObject | null> {
    try {
        const r = await client().send(new GetObjectCommand({
            Bucket: bucket(), Key: key,
            ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
        }))
        if (!r.Body) return null
        const total = r.ContentRange ? Number(r.ContentRange.split('/')[1]) : undefined
        return {
            body: r.Body.transformToWebStream(), contentType: r.ContentType, bytes: r.ContentLength, etag: r.ETag,
            ...(total !== undefined && Number.isFinite(total) ? { totalBytes: total } : {}),
        }
    } catch (err) {
        const e = err as { name?: string; $metadata?: { httpStatusCode?: number } }
        if (e.name === 'NoSuchKey' || e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return null
        throw err
    }
}

/** The object's size and type without its body (to answer a Range request), or null when it does not exist. */
export async function headObject(key: string): Promise<{ bytes: number; contentType: string | undefined } | null> {
    try {
        const r = await client().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }))
        return typeof r.ContentLength === 'number' ? { bytes: r.ContentLength, contentType: r.ContentType } : null
    } catch (err) {
        const e = err as { name?: string; $metadata?: { httpStatusCode?: number } }
        if (e.name === 'NoSuchKey' || e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return null
        throw err
    }
}
