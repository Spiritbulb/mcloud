// Stores an image sent by a mobile app in the merchant B2 bucket (@mcloud/merchant/b2) and returns the
// URL to save. The routes decide the key and check the caller may write there before calling this.
import { b2Configured, objectUrl, putObject } from '@mcloud/merchant/b2'
import { MOBILE_IMAGE_TYPES } from '@mcloud/merchant/upload-key'

export const MOBILE_MAX_BYTES = 8 * 1024 * 1024 // 8 MB; the apps resize to well under this first

export type Stored = { ok: true; key: string; url: string } | { ok: false; status: number; error: string }

/** The extension for a mobile image upload, or null when its type is not one we accept. */
export function mobileImageExt(file: File): string | null {
    return MOBILE_IMAGE_TYPES[file.type] ?? null
}

export async function storeMobileImage(key: string, file: File, log: string): Promise<Stored> {
    if (!b2Configured()) {
        console.error(`[${log}] B2 is not configured`)
        return { ok: false, status: 503, error: 'Uploads are unavailable right now' }
    }
    const body = new Uint8Array(await file.arrayBuffer())
    if (body.byteLength === 0) return { ok: false, status: 400, error: 'Empty file' }
    if (body.byteLength > MOBILE_MAX_BYTES) return { ok: false, status: 400, error: 'File too large. Maximum is 8 MB.' }
    try {
        await putObject(key, body, file.type)
        return { ok: true, key, url: objectUrl(key) }
    } catch (err) {
        const e = err as { name?: string; message?: string }
        console.error(`[${log}] B2 put failed`, e.name, e.message)
        return { ok: false, status: 502, error: 'Upload failed. Try again.' }
    }
}
