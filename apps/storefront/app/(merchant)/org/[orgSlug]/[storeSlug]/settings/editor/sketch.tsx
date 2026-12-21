'use client'

import { createContext, useContext } from 'react'
import { cn } from '@mcloud/ui/utils'
import { SKETCH_H, SKETCH_W, sketchFor, type Sketch, type Tone } from './sketch-data'

/** The store's colours the sketches are drawn in: its page scheme's jobs. */
export type SketchColors = { background: string; text: string; headings: string; button: string; accent: string }

const SketchColorsContext = createContext<SketchColors | null>(null)

/** Gives every sketch below it the store's colours, so a dark store gets dark sketches. */
export const SketchColorsProvider = SketchColorsContext.Provider

const FILL: Record<Tone, { fill: string; opacity?: number }> = {
    bg: { fill: 'var(--sk-bg)' },
    ink: { fill: 'var(--sk-ink)' },
    text: { fill: 'var(--sk-text)', opacity: 0.45 },
    line: { fill: 'var(--sk-text)', opacity: 0.22 },
    panel: { fill: 'var(--sk-text)', opacity: 0.07 },
    img: { fill: 'var(--sk-text)', opacity: 0.17 },
    button: { fill: 'var(--sk-button)' },
    accent: { fill: 'var(--sk-accent)' },
}

function vars(colors: SketchColors | null): React.CSSProperties {
    // Without the store's colours, the Editor's own.
    return {
        '--sk-bg': colors?.background ?? 'var(--color-card)',
        '--sk-ink': colors?.headings ?? 'var(--color-foreground)',
        '--sk-text': colors?.text ?? 'var(--color-foreground)',
        '--sk-button': colors?.button ?? 'var(--color-primary)',
        '--sk-accent': colors?.accent ?? 'var(--color-primary)',
        backgroundColor: 'var(--sk-bg)',
    } as React.CSSProperties
}

function Shapes({ sketch }: { sketch: Sketch }) {
    return (
        <>
            {sketch.map((s, i) => {
                const { fill, opacity } = FILL[s.tone]
                if (s.kind === 'rect') return <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} fill={fill} opacity={opacity} />
                if (s.kind === 'circle') return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={fill} opacity={opacity} />
                return <polygon key={i} points={s.points} fill={fill} opacity={opacity} />
            })}
        </>
    )
}

/** A section, or one of its layouts, drawn small. Decorative: the label beside it names it. */
export function SectionSketch({ type, layout, defaultLayout, className }: { type: string; layout?: string; defaultLayout?: string; className?: string }) {
    const colors = useContext(SketchColorsContext)
    return (
        <svg
            viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`}
            aria-hidden
            className={cn('block aspect-[16/10] w-full rounded', className)}
            style={vars(colors)}
        >
            <Shapes sketch={sketchFor(type, layout, defaultLayout)} />
        </svg>
    )
}

/** A whole page: its sections stacked top to bottom, cropped to the frame. */
export function PageSketch({ types, className }: { types: readonly string[]; className?: string }) {
    const colors = useContext(SketchColorsContext)
    const list = types.length ? types : ['story']
    return (
        <svg
            // At least two sections tall, so a one-section page is not stretched to fill the frame.
            viewBox={`0 0 ${SKETCH_W} ${5 + SKETCH_H * Math.max(list.length, 2)}`}
            preserveAspectRatio="xMidYMin slice"
            aria-hidden
            className={cn('block aspect-[4/5] w-full rounded', className)}
            style={vars(colors)}
        >
            {/* A thin nav bar, so it reads as a page. */}
            <rect x={0} y={0} width={SKETCH_W} height={5} fill="var(--sk-text)" opacity={0.07} />
            <rect x={4} y={1.8} width={10} height={1.6} fill="var(--sk-ink)" opacity={0.8} />
            {list.map((type, i) => (
                <g key={i} transform={`translate(0 ${5 + i * SKETCH_H})`}>
                    <Shapes sketch={sketchFor(type)} />
                </g>
            ))}
        </svg>
    )
}
