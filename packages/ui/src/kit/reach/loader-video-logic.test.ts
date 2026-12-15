import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startReachLoader, type LoaderVideo } from './loader-video-logic.ts'

function fakeVideo({ mp4 = true, blocked = false } = {}) {
    const v = {
        src: '',
        poster: '',
        muted: false,
        plays: 0,
        canPlayType: (type: string) => (type.startsWith('video/mp4') && mp4 ? 'probably' : type.startsWith('video/webm') ? 'maybe' : ''),
        play: () => {
            v.plays++
            return blocked ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve()
        },
    }
    return v satisfies LoaderVideo
}
const settle = () => new Promise((r) => setTimeout(r, 0))

test('plays the H.264 video for the theme on screen', () => {
    const light = fakeVideo()
    startReachLoader(light, '/brand', { dark: false, reduce: false })
    assert.equal(light.src, '/brand/reach-loader-light.mp4')
    assert.equal(light.plays, 1)
    // React leaves `muted` out of server HTML, and browsers only autoplay muted video.
    assert.equal(light.muted, true)

    const dark = fakeVideo()
    startReachLoader(dark, '/brand', { dark: true, reduce: false })
    assert.equal(dark.src, '/brand/reach-loader-dark.mp4')
})

test('falls back to WebM where H.264 does not play (Chromium without the codec)', () => {
    const v = fakeVideo({ mp4: false })
    startReachLoader(v, '/brand', { dark: true, reduce: false })
    assert.equal(v.src, '/brand/reach-loader-dark.webm')
})

test('with reduced motion it shows the still wordmark and downloads no video', () => {
    const v = fakeVideo()
    startReachLoader(v, '/brand', { dark: true, reduce: true })
    assert.equal(v.src, '')
    assert.equal(v.plays, 0)
    assert.equal(v.poster, '/brand/reach-wordmark-dark.svg')
})

test('when the browser refuses to autoplay (iOS Low Power Mode), the still wordmark shows', async () => {
    const v = fakeVideo({ blocked: true })
    startReachLoader(v, '/brand', { dark: false, reduce: false })
    await settle()
    assert.equal(v.poster, '/brand/reach-wordmark-light.svg')
})

test('starts once: the inline script and the effect may both call it', () => {
    const v = fakeVideo()
    startReachLoader(v, '/brand', { dark: false, reduce: false })
    startReachLoader(v, '/brand', { dark: true, reduce: false })
    assert.equal(v.src, '/brand/reach-loader-light.mp4')
    assert.equal(v.plays, 1)
})

test('it needs nothing from outside its own body, so loader.tsx can print it into an inline script', () => {
    const rebuilt = new Function(`return (${startReachLoader.toString()})`)() as typeof startReachLoader
    const v = fakeVideo({ mp4: false })
    rebuilt(v, '/b', { dark: false, reduce: false })
    assert.equal(v.src, '/b/reach-loader-light.webm')
})
