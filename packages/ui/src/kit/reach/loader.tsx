'use client'

import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { cn } from '../../utils'
import { LETTERS, reachFrame, reachLoaderEngine, runReachLoader, type Box, type Shape } from './loader-logic'

// Reach's loading state for route `loading.tsx` files: the R mark stretches into the wordmark and a shine sweeps
// it, on a loop (loader-logic.ts has the story and the timing). Same contract as the kit's BrandLoader: it fades in
// after a short delay so a fast navigation never flashes it; `fullscreen` covers the viewport (above a layout that
// renders no chrome yet), otherwise it fills the content area of a shell already on screen. With reduced motion it
// shows the finished wordmark, still.
//
// A cold load shows this as the Suspense fallback of a page still streaming, and React never hydrates a fallback,
// so an effect alone would leave the first frame frozen. The server HTML therefore carries the engine as an inline
// script that starts the loop as soon as the browser parses it; when React renders the loader itself (a client-side
// navigation), the effect starts it instead.

const ASPECT = 2.4
/** The server renders the mark at rest, and the first loop carries on from there once hydrated. */
const START = 0.35
const FIRST = reachFrame(START, ASPECT)
const at = (s: Shape) => ({ transform: s.transform, opacity: s.opacity })
const bar = (b: Box) => ({ x: b.x, y: b.y, width: b.w, height: b.h, fill: FIRST.gold })
const SCRIPT = `(${reachLoaderEngine.toString()})().run(document.currentScript.previousElementSibling,${ASPECT},${START})`
const noSubscribe = () => () => {}

const css = `
@keyframes rl-in { from { opacity: 0 } to { opacity: 1 } }
.rl { opacity: 0; animation: rl-in .3s ease-out .15s forwards }
@media (prefers-reduced-motion: reduce) { .rl { animation-duration: 0s } }
`

const E = (
    <>
        <rect x="482" y="111" width="43" height="411" />
        <rect x="482" y="111" width="279" height="37" />
        <rect x="482" y="296" width="255" height="34" />
        <rect x="482" y="484" width="290" height="38" />
    </>
)
const A = (
    <>
        <path d="M813 522 L1001 111 H1039 L1228 522 H1184 L1019 153 L853 522 Z" />
        <path d="M879 377 H1162 L1178 412 H863 Z" />
    </>
)

export function ReachLoader({
    label = 'Loading…',
    fullscreen = false,
    className,
}: {
    label?: string
    fullscreen?: boolean
    className?: string
}) {
    const svgRef = useRef<SVGSVGElement>(null)
    const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
    const ref = (name: string) => `rl-${id}-${name}`

    // True in the server HTML and while hydrating it; false when React renders the loader on the client.
    const fromServer = useSyncExternalStore(noSubscribe, () => false, () => true)

    useEffect(() => {
        if (svgRef.current) return runReachLoader(svgRef.current, ASPECT, START)
    }, [])

    return (
        <div
            role="status"
            aria-live="polite"
            className={cn(
                'rl flex items-center justify-center',
                fullscreen ? 'fixed inset-0 z-50 bg-background' : 'min-h-[calc(100dvh-6rem)] w-full md:min-h-[calc(100dvh-7rem)]',
                className,
            )}
        >
            <style>{css}</style>
            <svg
                ref={svgRef}
                aria-hidden
                viewBox={FIRST.viewBox}
                preserveAspectRatio="xMidYMid meet"
                className="aspect-[12/5] w-[min(20rem,72vw)] text-foreground"
            >
                <defs>
                    <clipPath id={ref('up')} clipPathUnits="userSpaceOnUse">
                        <rect data-k="clip-up" x="-5000" y="-3000" width="12000" height={3000 + FIRST.clipUpY} />
                    </clipPath>
                    <clipPath id={ref('down')} clipPathUnits="userSpaceOnUse">
                        <rect data-k="clip-down" x="-5000" y={FIRST.clipDownY} width="12000" height="4000" />
                    </clipPath>
                    <filter id={ref('white')} x="-5%" y="-5%" width="110%" height="110%">
                        <feFlood floodColor="#fff" />
                        <feComposite in2="SourceAlpha" operator="in" />
                    </filter>
                    <linearGradient id={ref('shine-grad')} x1="0" x2="1" y1="0" y2="0">
                        <stop offset="0" stopColor="#fff" stopOpacity="0" />
                        <stop offset=".45" stopColor="#fff8e2" stopOpacity=".85" />
                        <stop offset=".55" stopColor="#fff" stopOpacity=".95" />
                        <stop offset="1" stopColor="#fff" stopOpacity="0" />
                    </linearGradient>
                    <mask id={ref('shine-mask')} maskUnits="userSpaceOnUse" x="-5000" y="-3000" width="12000" height="7000">
                        <use href={`#${ref('logo')}`} filter={`url(#${ref('white')})`} />
                    </mask>
                </defs>
                <g data-k="world" {...at(FIRST.world)}>
                    <g id={ref('logo')}>
                        <g clipPath={`url(#${ref('up')})`} fill="currentColor">
                            {LETTERS.map((l, i) => (
                                <g key={l.id} data-k={l.id} {...at(FIRST.letters[i])}>{l.id.startsWith('E') ? E : A}</g>
                            ))}
                        </g>
                        <g clipPath={`url(#${ref('down')})`} fill="currentColor">
                            <g data-k="C" {...at(FIRST.ch[0])}>
                                <path d="M1616.6 320.8 A188 188 0 1 0 1616.6 591.2" fill="none" stroke="currentColor" strokeWidth="42" />
                            </g>
                            <g data-k="H" {...at(FIRST.ch[1])}>
                                <rect x="1733" y="250" width="41" height="411" />
                                <rect x="2035" y="250" width="40" height="411" />
                                <rect x="1774" y="435" width="261" height="36" />
                            </g>
                        </g>
                        <rect data-k="bottom" {...bar(FIRST.bottomBar)} />
                        <rect data-k="top" {...bar(FIRST.topBar)} />
                        <g data-k="word-r" fill="currentColor" {...at(FIRST.wordR)}>
                            <rect x="57" y="111" width="41" height="411" />
                            <path d="M57 111 H225 C320 111 380 165 380 251 C380 337 320 391 225 391 H57 V355 H225 C297 355 338 316 338 251 C338 186 297 148 225 148 H57 Z" />
                            <path d="M230 373 H278 L382 522 H339 Z" />
                        </g>
                        <path
                            data-k="mark-r"
                            {...at(FIRST.markR)}
                            fill="currentColor"
                            fillRule="evenodd"
                            d="M383 355 H520 C607 355 660 402 660 471 C660 521 634 557 593 573 L666 675 H586 L525 586 H457 V675 H383 Z M457 414 H519 C563 414 586 436 586 471 C586 506 563 528 519 528 H457 Z"
                        />
                    </g>
                    <g mask={`url(#${ref('shine-mask')})`}>
                        <g data-k="shine" {...at(FIRST.shine)}>
                            <rect x="0" y="-400" width="460" height="1600" fill={`url(#${ref('shine-grad')})`} />
                        </g>
                    </g>
                </g>
            </svg>
            {fromServer && <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />}
            <span className="sr-only">{label}</span>
        </div>
    )
}
