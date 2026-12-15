'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../utils'
import { compactCount, funnelLayout } from './funnel-chart-logic'

const MIN_WIDTH = 560

export type FunnelChartStep = {
    id: string
    /** Short name under the column (two short lines at most). */
    shortLabel: string
    /** Full name, first line of the tooltip. */
    label: string
    /** null: not measured yet. */
    value: number | null
    /** Further tooltip lines, e.g. "64% of stores created". */
    details?: string[]
}

/**
 * Steps of a funnel as columns on one count axis, with a soft band from each column's top to the
 * next so the drop reads as the funnel's shape. One series: the brand colour, recessive grid, the
 * count on each cap, details on hover or focus. `highlight` names the link (by the index of the
 * step it ends at) to stress, e.g. the biggest drop, with `highlightLabel` set beside it.
 * Colours come from the app's tokens, so it follows light and dark mode.
 */
export function FunnelChart({
    steps,
    label,
    height = 300,
    highlight = null,
    highlightLabel,
    className,
}: {
    steps: FunnelChartStep[]
    /** What the chart shows, for screen readers. */
    label: string
    height?: number
    highlight?: number | null
    highlightLabel?: string
    className?: string
}) {
    const box = useRef<HTMLDivElement>(null)
    const [width, setWidth] = useState(720)
    const [active, setActive] = useState<number | null>(null)

    useLayoutEffect(() => {
        const el = box.current
        if (!el) return
        // Narrower than MIN_WIDTH (phones), the chart keeps its width and scrolls sideways.
        const measure = () => setWidth(Math.max(MIN_WIDTH, Math.round(el.clientWidth)))
        measure()
        const ro = new ResizeObserver(measure)
        ro.observe(el)
        return () => ro.disconnect()
    }, [])

    const layout = funnelLayout(steps, { width, height })
    const { plot, bands, links, ticks } = layout
    const activeBand = active === null ? null : bands[active]
    const activeStep = active === null ? null : steps[active]

    return (
        <div ref={box} className={cn('w-full overflow-x-auto', className)}>
        <div className="relative" style={{ width }}>
            <svg width={width} height={height} role="img" aria-label={label} className="block overflow-visible">
                {/* Grid and axis: hairline, one step off the surface. */}
                {ticks.map((t) => (
                    <g key={t.value}>
                        <line x1={plot.left} x2={plot.right} y1={t.y} y2={t.y} className="stroke-border" strokeWidth={1} shapeRendering="crispEdges" />
                        <text x={plot.left - 8} y={t.y} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[12px] tabular-nums">
                            {compactCount(t.value)}
                        </text>
                    </g>
                ))}

                {/* Hover highlight behind the active slot. */}
                {activeBand && (
                    <rect x={activeBand.x + 2} y={plot.top - 20} width={activeBand.width - 4} height={plot.bottom - plot.top + 20} rx={6} className="fill-muted" opacity={0.6} />
                )}

                {/* The funnel's shape: a wash from each top to the next. */}
                {links.map((k) => (
                    <polygon
                        key={`${k.from}-${k.to}`}
                        points={k.points}
                        className="fill-[rgb(var(--brand))]"
                        opacity={highlight === k.to ? 0.22 : 0.1}
                    />
                ))}

                {/* Columns: 4px rounded top, square at the baseline. */}
                {bands.map((b, i) =>
                    b.height > 0 ? (
                        <path key={steps[i].id} d={columnPath(b.colX, b.top, b.colWidth, b.height)} className="fill-[rgb(var(--brand))]" />
                    ) : null,
                )}

                {/* Value on each cap; "Not tracked" on the baseline of an unmeasured step. */}
                {bands.map((b, i) => (
                    <text
                        key={`v-${steps[i].id}`}
                        x={b.colX + b.colWidth / 2}
                        y={b.top - 8}
                        textAnchor="middle"
                        className={cn('text-[13px] tabular-nums', steps[i].value === null ? 'fill-muted-foreground' : 'fill-foreground font-medium')}
                    >
                        {steps[i].value === null ? 'Not tracked' : steps[i].value!.toLocaleString('en-US')}
                    </text>
                ))}

                {/* The one drop worth naming. */}
                {highlight !== null && highlightLabel && (() => {
                    const k = links.find((l) => l.to === highlight)
                    if (!k) return null
                    const l = bands[k.from]
                    const r = bands[k.to]
                    const x = (l.colX + l.colWidth + r.colX) / 2
                    const y = Math.max(plot.top + 12, Math.min(plot.bottom - 8, (l.top + r.top) / 2 + (plot.bottom - (l.top + r.top) / 2) / 2))
                    return (
                        <text x={x} y={y} textAnchor="middle" className="fill-foreground text-[12px] font-medium">
                            {highlightLabel}
                        </text>
                    )
                })()}

                {/* Step names under the baseline. */}
                {bands.map((b, i) => {
                    const lines = wrap(steps[i].shortLabel, Math.max(8, Math.floor(b.width / 7)))
                    return (
                        <text key={`l-${steps[i].id}`} x={b.x + b.width / 2} y={plot.bottom + 18} textAnchor="middle" className="fill-muted-foreground text-[12px]">
                            {lines.map((line, j) => (
                                <tspan key={j} x={b.x + b.width / 2} dy={j === 0 ? 0 : 15}>{line}</tspan>
                            ))}
                        </text>
                    )
                })}

                {/* Hit targets: the whole slot, bigger than the column, focusable for keyboards. */}
                {bands.map((b, i) => (
                    <rect
                        key={`h-${steps[i].id}`}
                        x={b.x}
                        y={plot.top - 24}
                        width={b.width}
                        height={height - plot.top + 24}
                        fill="transparent"
                        tabIndex={0}
                        role="button"
                        aria-label={[steps[i].label, steps[i].value === null ? 'not tracked yet' : steps[i].value!.toLocaleString('en-US'), ...(steps[i].details ?? [])].join(', ')}
                        className="cursor-default outline-none"
                        onMouseEnter={() => setActive(i)}
                        onMouseLeave={() => setActive((a) => (a === i ? null : a))}
                        onFocus={() => setActive(i)}
                        onBlur={() => setActive((a) => (a === i ? null : a))}
                    />
                ))}
            </svg>

            {activeBand && activeStep && (
                <div
                    role="tooltip"
                    className="pointer-events-none absolute z-10 w-56 rounded-md border border-border bg-popover px-3 py-2 text-[13px] text-popover-foreground shadow-md"
                    style={{
                        left: Math.min(Math.max(0, activeBand.x + activeBand.width / 2 - 112), width - 224),
                        top: Math.max(0, activeBand.top - 96),
                    }}
                >
                    <p className="font-medium">{activeStep.label}</p>
                    <p className="tabular-nums">{activeStep.value === null ? 'Not tracked yet' : activeStep.value.toLocaleString('en-US')}</p>
                    {activeStep.details?.map((d) => (
                        <p key={d} className="text-muted-foreground">{d}</p>
                    ))}
                </div>
            )}
        </div>
        </div>
    )
}

/** A column with a 4px rounded top and a square foot on the baseline. */
function columnPath(x: number, y: number, w: number, h: number): string {
    const r = Math.min(4, w / 2, h)
    return [
        `M${x},${y + h}`,
        `V${y + r}`,
        `Q${x},${y} ${x + r},${y}`,
        `H${x + w - r}`,
        `Q${x + w},${y} ${x + w},${y + r}`,
        `V${y + h}`,
        'Z',
    ].join(' ')
}

/** Splits a short label into at most two lines of about `max` characters. */
function wrap(text: string, max: number): string[] {
    if (text.length <= max) return [text]
    const words = text.split(' ')
    let first = ''
    let i = 0
    while (i < words.length && (first + (first ? ' ' : '') + words[i]).length <= max) {
        first += (first ? ' ' : '') + words[i]
        i += 1
    }
    if (!first) return [text]
    return [first, words.slice(i).join(' ')]
}
