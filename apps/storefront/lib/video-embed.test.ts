import assert from 'node:assert/strict'
import { videoEmbed } from './video-embed'

const yt = (id: string, vertical = false) => ({ provider: 'youtube', id, vertical, src: `https://www.youtube-nocookie.com/embed/${id}` })
assert.deepEqual(videoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), yt('dQw4w9WgXcQ'))
assert.deepEqual(videoEmbed('https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=42s'), yt('dQw4w9WgXcQ'))
assert.deepEqual(videoEmbed('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), yt('dQw4w9WgXcQ'))
assert.deepEqual(videoEmbed('https://youtu.be/dQw4w9WgXcQ?si=abc'), yt('dQw4w9WgXcQ'))
assert.deepEqual(videoEmbed('https://www.youtube.com/shorts/dQw4w9WgXcQ'), yt('dQw4w9WgXcQ', true))
assert.deepEqual(videoEmbed('https://www.youtube.com/embed/dQw4w9WgXcQ'), yt('dQw4w9WgXcQ'))
assert.deepEqual(videoEmbed('  youtube.com/watch?v=dQw4w9WgXcQ  '), yt('dQw4w9WgXcQ'), 'no scheme')
assert.deepEqual(videoEmbed('https://www.tiktok.com/@duka.ke/video/7234567890123456789?is_from_webapp=1'), {
  provider: 'tiktok', id: '7234567890123456789', vertical: true, src: 'https://www.tiktok.com/embed/v2/7234567890123456789',
})
for (const bad of [
  'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
  'javascript:alert(1)', 'https://vm.tiktok.com/ZMabc/', 'https://www.tiktok.com/@x/video/abc', '', null, 42,
]) assert.equal(videoEmbed(bad), null, `rejects ${String(bad)}`)
console.log('video-embed.test.ts: all assertions passed')
