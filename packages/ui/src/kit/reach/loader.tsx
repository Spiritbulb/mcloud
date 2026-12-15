'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { cn } from '../../utils'
import { startReachLoader } from './loader-video-logic'

// Reach's loading state for route `loading.tsx` files: the R mark stretches into the wordmark and a shine sweeps
// it, on a loop. Same contract as the kit's BrandLoader: it fades in after a short delay so a fast navigation never
// flashes it; `fullscreen` covers the viewport (above a layout that renders no chrome yet), otherwise it fills the
// content area of a shell already on screen.
//
// It plays a video, not the animated SVG it is drawn from (loader-logic.ts, loader-svg.ts): the loader is on screen
// while the page's JavaScript loads, and an animation moved by script froze for up to half a second at a time
// then, where a video keeps playing. `npm run render:loader -w @mcloud/ui` records the videos into the storefront's
// public/brand. Light is recorded on white and blended with multiply, dark on black with screen, so either
// disappears into the page background without matching its colour exactly; the loader paints that background
// itself so the blend always has it to work against.
//
// A cold load shows this as the Suspense fallback of a page still streaming, which React never hydrates, so the
// server HTML carries startReachLoader as an inline script; when React renders the loader (a client-side
// navigation), the effect starts it instead.

const BASE = '/brand'
const SCRIPT = `(${startReachLoader.toString()})(document.currentScript.previousElementSibling,${JSON.stringify(BASE)})`
const noSubscribe = () => () => {}

const css = `
@keyframes rl-in { from { opacity: 0 } to { opacity: 1 } }
.rl { opacity: 0; animation: rl-in .3s ease-out .15s forwards }
@media (prefers-reduced-motion: reduce) { .rl { animation-duration: 0s } }
`

export function ReachLoader({
    label = 'Loading…',
    fullscreen = false,
    className,
}: {
    label?: string
    fullscreen?: boolean
    className?: string
}) {
    const videoRef = useRef<HTMLVideoElement>(null)
    // True in the server HTML and while hydrating it; false when React renders the loader on the client.
    const fromServer = useSyncExternalStore(noSubscribe, () => false, () => true)

    useEffect(() => {
        if (videoRef.current) startReachLoader(videoRef.current, BASE)
    }, [])

    return (
        <div
            role="status"
            aria-live="polite"
            className={cn(
                'rl flex items-center justify-center bg-background',
                fullscreen ? 'fixed inset-0 z-50' : 'min-h-[calc(100dvh-6rem)] w-full md:min-h-[calc(100dvh-7rem)]',
                className,
            )}
        >
            <style>{css}</style>
            <video
                ref={videoRef}
                aria-hidden
                muted
                loop
                playsInline
                autoPlay
                disablePictureInPicture
                width={960}
                height={400}
                className="aspect-[12/5] h-auto w-[min(20rem,72vw)] object-contain mix-blend-multiply dark:mix-blend-screen"
            />
            {fromServer && <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />}
            <span className="sr-only">{label}</span>
        </div>
    )
}
