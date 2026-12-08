// Records the Reach loader (src/kit/reach/loader-logic.ts) into the videos loader.tsx plays: light and dark, as
// H.264 MP4 and a VP9 WebM fallback, 960x400 at 60 fps, one loop (DURATION + HOLD). Run it after changing the
// animation:
//
//   npm run render:loader -w @mcloud/ui            (writes to apps/storefront/public/brand)
//
// Needs Playwright's Chromium (`npx playwright install chromium`) and ffmpeg with libx264 and libvpx-vp9 on PATH.
// Light is drawn on white and dark on black: loader.tsx blends them into the page (multiply, screen).
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LETTERS, REACH_LOADER_DURATION, REACH_LOADER_HOLD, reachLoaderEngine } from '../src/kit/reach/loader-logic.ts'
import { reachLoaderSvg } from '../src/kit/reach/loader-svg.ts'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright') as typeof import('playwright')

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../../../apps/storefront/public/brand'))
const [W, H, FPS] = [960, 400, 60]
const FRAMES = Math.round((REACH_LOADER_DURATION + REACH_LOADER_HOLD) * FPS)
/** reach-theme.css --foreground, light and dark. */
const THEMES = [
    { name: 'light', ink: 'rgb(24,24,27)', paper: 'white' },
    { name: 'dark', ink: 'rgb(236,236,239)', paper: 'black' },
]

function ffmpeg(args: string[]) {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
    if (r.error || r.status !== 0) throw new Error(`ffmpeg failed${r.error ? `: ${r.error.message}` : ''}`)
}

const work = mkdtempSync(join(tmpdir(), 'reach-loader-'))
const browser = await chromium.launch()
try {
    for (const theme of THEMES) {
        const page = await browser.newPage({ viewport: { width: W, height: H } })
        await page.setContent(`<!doctype html><body style="margin:0;color:${theme.ink}">${reachLoaderSvg(W, H, LETTERS)}</body>`)
        await page.evaluate((engine) => {
            ;(window as unknown as { E: unknown }).E = new Function(`return (${engine})()`)()
        }, reachLoaderEngine.toString())
        for (let i = 0; i < FRAMES; i++) {
            await page.evaluate(([t, aspect]) => {
                const e = (window as unknown as { E: ReturnType<typeof reachLoaderEngine> }).E
                e.paint(document.querySelector('svg')!, e.reachFrame(t, aspect))
            }, [i / FPS, W / H])
            await page.screenshot({ path: join(work, `${theme.name}-${String(i).padStart(3, '0')}.png`), omitBackground: true })
        }
        await page.close()

        const input = ['-f', 'lavfi', '-i', `color=${theme.paper}:s=${W}x${H}:r=${FPS}`, '-framerate', String(FPS), '-i', join(work, `${theme.name}-%03d.png`)]
        const flatten = ['-filter_complex', '[0][1]overlay=shortest=1,format=yuv420p', '-an']
        // High profile, level 4.0: loader-video-logic.ts asks the browser for exactly that.
        ffmpeg([...input, ...flatten, '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'veryslow', '-crf', '26', '-movflags', '+faststart', join(OUT, `reach-loader-${theme.name}.mp4`)])
        ffmpeg([...input, ...flatten, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '40', '-row-mt', '1', join(OUT, `reach-loader-${theme.name}.webm`)])
        console.log(`${theme.name}: ${FRAMES} frames → ${OUT}/reach-loader-${theme.name}.{mp4,webm}`)
    }
} finally {
    await browser.close()
    rmSync(work, { recursive: true, force: true })
}
