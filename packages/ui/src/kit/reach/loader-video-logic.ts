// Starts the Reach loader's video (loader.tsx): the light or dark recording, H.264 where the browser plays it and
// WebM elsewhere. With reduced motion, or when the browser will not autoplay (iOS Low Power Mode), it shows the
// still wordmark instead. Once per <video>.
//
// It uses nothing from outside its own body (no imports, no module-level names), so loader.tsx can print it into
// an inline script: a route's loading.tsx is the Suspense fallback of a page still streaming, React never
// hydrates a fallback, so on a cold load an effect would never run. The test rebuilds it from its source text.

export type LoaderVideo = {
    src: string
    poster: string
    muted: boolean
    canPlayType(type: string): string
    play(): Promise<void> | undefined
}

export function startReachLoader(video: LoaderVideo, base: string, env?: { dark: boolean; reduce: boolean }) {
    if (video.src || video.poster) return
    const dark = env ? env.dark : document.documentElement.classList.contains('dark')
    const reduce = env ? env.reduce : window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const theme = dark ? 'dark' : 'light'
    const still = base + '/reach-wordmark-' + theme + '.svg'
    if (reduce) {
        video.poster = still
        return
    }
    // High profile, level 4.0: what scripts/render-reach-loader.ts encodes.
    const mp4 = video.canPlayType('video/mp4; codecs="avc1.640028"') !== ''
    // React leaves `muted` out of server HTML, and browsers only autoplay muted video.
    video.muted = true
    video.src = base + '/reach-loader-' + theme + (mp4 ? '.mp4' : '.webm')
    const playing = video.play()
    if (playing) playing.catch(function () { video.poster = still })
}
