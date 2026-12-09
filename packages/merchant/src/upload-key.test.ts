import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseUploadKey, checkUploadHeaders, publicObjectUrl, uniqueUploadKey, isServableImageType, MAX_UPLOAD_BYTES, avatarKey, parseMediaKey, userKeySegment } from './upload-key.ts'

const ID = '123e4567-e89b-12d3-a456-426614174000'

test('accepts keys inside a store', () => {
  assert.deepEqual(parseUploadKey(`store-assets/${ID}/logo/photo.webp`), {
    bucket: 'store-assets', storeId: ID, key: `store-assets/${ID}/logo/photo.webp`,
  })
  assert.ok(parseUploadKey(`product-images/${ID}/products/My Shoe (1).jpg`))
  assert.ok(parseUploadKey(`store-assets/${ID}/slides/0/a.png`))
})

test('rejects other buckets, non-uuid stores, traversal and junk', () => {
  assert.equal(parseUploadKey(null), null)
  assert.equal(parseUploadKey(''), null)
  assert.equal(parseUploadKey('theme/photo.png'), null)
  assert.equal(parseUploadKey(`other/${ID}/a.png`), null)
  assert.equal(parseUploadKey('store-assets/__storeId__/gallery/0/a.png'), null)
  assert.equal(parseUploadKey(`store-assets/${ID}`), null)
  assert.equal(parseUploadKey(`store-assets/${ID}/../${ID}/a.png`), null)
  assert.equal(parseUploadKey(`store-assets/${ID}//a.png`), null)
  assert.equal(parseUploadKey(`store-assets/${ID}/a..png`), null)
  assert.equal(parseUploadKey(`store-assets/${ID}/.hidden`), null)
  assert.equal(parseUploadKey(`store-assets/${ID}/${'x'.repeat(500)}`), null)
})

test('upload headers: images only, bounded, length required', () => {
  assert.deepEqual(checkUploadHeaders('image/png', '1000'), { ok: true })
  assert.equal((checkUploadHeaders('image/svg+xml', '1000') as any).status, 415)
  assert.equal((checkUploadHeaders('text/html', '1000') as any).status, 415)
  assert.equal((checkUploadHeaders(null, '1000') as any).status, 415)
  assert.equal((checkUploadHeaders('image/png', null) as any).status, 411)
  assert.equal((checkUploadHeaders('image/png', String(MAX_UPLOAD_BYTES + 1)) as any).status, 413)
})

test('publicObjectUrl joins the base and encodes each segment', () => {
  assert.equal(
    publicObjectUrl('https://s3.eu-central-003.backblazeb2.com/mcloud/', `store-assets/${ID}/products/My Shoe (1).jpg`),
    `https://s3.eu-central-003.backblazeb2.com/mcloud/store-assets/${ID}/products/My%20Shoe%20(1).jpg`,
  )
})

test('uniqueUploadKey tags the file name and keeps the key valid', () => {
  assert.equal(uniqueUploadKey(`store-assets/${ID}/logo/photo.webp`, 'a1b2c3d4'), `store-assets/${ID}/logo/a1b2c3d4-photo.webp`)
  const long = uniqueUploadKey(`store-assets/${ID}/products/${'x'.repeat(118)}.jpg`, 'a1b2c3d4')
  const file = long.split('/').pop()!
  assert.equal(file.length, 120)
  assert.ok(file.startsWith('a1b2c3d4-') && file.endsWith('.jpg'))
  assert.ok(parseUploadKey(long))
})

test('isServableImageType allows raster images only', () => {
  assert.equal(isServableImageType('image/jpeg'), true)
  assert.equal(isServableImageType('image/webp; charset=binary'), true)
  assert.equal(isServableImageType('image/svg+xml'), false)
  assert.equal(isServableImageType('text/html'), false)
  assert.equal(isServableImageType(undefined), false)
})

test('avatarKey keeps legacy ids to safe characters', () => {
  assert.equal(userKeySegment('auth0|abc.def'), 'uauth0_abc_def')
  assert.equal(avatarKey('user_01ABC', 'jpg', 'a1b2c3d4'), 'avatars/uuser_01ABC/a1b2c3d4-avatar.jpg')
})

test('parseMediaKey serves store uploads and avatars, nothing else', () => {
  assert.deepEqual(parseMediaKey(`product-images/${ID}/products/x.jpg`), { key: `product-images/${ID}/products/x.jpg` })
  const avatar = avatarKey('auth0|123', 'png', 'deadbeef')
  assert.deepEqual(parseMediaKey(avatar), { key: avatar })
  assert.equal(parseMediaKey('avatars/u1'), null)
  assert.equal(parseMediaKey('avatars/u1/a/b.jpg'), null)
  assert.equal(parseMediaKey('avatars/../x.jpg'), null)
  assert.equal(parseMediaKey('avatars/u1/..jpg'), null)
  assert.equal(parseMediaKey('other/u1/a.jpg'), null)
  assert.equal(parseMediaKey(null), null)
})

test('parseUploadKey never accepts an avatar key (only the avatar route writes those)', () => {
  assert.equal(parseUploadKey(avatarKey('user_1', 'jpg', 'abcd1234')), null)
})

test('video uploads: mp4 and webm up to 4 MB, only when allowed (Pro)', async () => {
  const { MAX_VIDEO_BYTES, uploadLimit } = await import('./upload-key.ts')
  assert.equal(MAX_VIDEO_BYTES, 4 * 1024 * 1024, 'under the 4.5 MB request body Vercel functions accept')
  assert.deepEqual(checkUploadHeaders('video/mp4', '1000', { allowVideo: true }), { ok: true })
  assert.deepEqual(checkUploadHeaders('video/webm; codecs=vp9', '1000', { allowVideo: true }), { ok: true })
  assert.equal((checkUploadHeaders('video/mp4', '1000') as any).status, 403, 'not allowed below Pro')
  assert.match((checkUploadHeaders('video/mp4', '1000') as any).error, /Pro plan/)
  assert.equal((checkUploadHeaders('video/quicktime', '1000', { allowVideo: true }) as any).status, 415)
  assert.equal((checkUploadHeaders('video/mp4', String(MAX_VIDEO_BYTES + 1), { allowVideo: true }) as any).status, 413)
  assert.deepEqual(checkUploadHeaders('video/mp4', String(MAX_VIDEO_BYTES), { allowVideo: true }), { ok: true })
  assert.equal((checkUploadHeaders('image/png', String(MAX_UPLOAD_BYTES + 1), { allowVideo: true }) as any).status, 413, 'images keep 5 MB')
  assert.equal(uploadLimit('video/mp4'), MAX_VIDEO_BYTES)
  assert.equal(uploadLimit('image/png'), MAX_UPLOAD_BYTES)
})

test('media serves raster images and the two video types', async () => {
  const { isServableMediaType } = await import('./upload-key.ts')
  assert.equal(isServableMediaType('video/mp4'), true)
  assert.equal(isServableMediaType('video/webm'), true)
  assert.equal(isServableMediaType('image/jpeg'), true)
  assert.equal(isServableMediaType('image/svg+xml'), false)
  assert.equal(isServableMediaType('text/html'), false)
  assert.equal(isServableMediaType('video/quicktime'), false)
})

test('Range headers', async () => {
  const { parseRange } = await import('./upload-key.ts')
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 })
  assert.deepEqual(parseRange('bytes=500-', 1000), { start: 500, end: 999 })
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 }, 'end is clamped')
  assert.equal(parseRange(null, 1000), null, 'no header: the whole file')
  assert.equal(parseRange('bytes=0-1,5-9', 1000), null, 'multiple ranges: the whole file')
  assert.equal(parseRange('bytes=1000-', 1000), 'invalid')
  assert.equal(parseRange('bytes=50-10', 1000), 'invalid')
  assert.equal(parseRange('items=0-1', 1000), null)
  assert.equal(parseRange('bytes=-0', 1000), 'invalid')
})

test('a partial (206) response is never stored by a cache; a whole file is, for good', async () => {
  const { mediaCacheHeaders } = await import('./upload-key.ts')
  assert.deepEqual(mediaCacheHeaders(true), { 'Cache-Control': 'no-store' })
  assert.deepEqual(mediaCacheHeaders(false), { 'Cache-Control': 'public, max-age=31536000, immutable', 'CDN-Cache-Control': 'public, max-age=31536000, immutable' })
})
