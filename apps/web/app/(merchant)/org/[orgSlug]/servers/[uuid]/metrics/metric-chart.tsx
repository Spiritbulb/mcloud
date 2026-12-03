'use client'

import { useState } from 'react'
import { formatRate } from '@/lib/server-samples'

// One measure over time: a 2px line over a faint area, a recessive grid, a crosshair and tooltip on
// hover (or touch), and a table view. Single series, so the panel title names it and no legend is
// needed. Strokes use non-scaling-stroke, so the SVG can stretch to its box without thickening.

export type ChartPoint = { at: number; value: number }
export type ChartUnit = 'percent' | 'rate'

const FORMAT: Record<ChartUnit, (v: number) => string> = {
    percent: (v) => `${Math.round(v)}%`,
    rate: formatRate,
}

const W = 600
const H = 160

function niceMax(max: number, percent: boolean): number {
    if (percent) return max > 50 ? 100 : max > 25 ? 50 : 25
    if (max <= 0) return 1
    const p = 10 ** Math.floor(Math.log10(max))
    const n = max / p
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

export default function MetricChart({
    title,
    points,
    unit,
    timeFormat,
}: {
    title: string
    points: ChartPoint[]
    unit: ChartUnit
    /** 'time' for ranges within a day, 'day' for longer. */
    timeFormat: 'time' | 'day'
}) {
    const [hover, setHover] = useState<number | null>(null)
    const format = FORMAT[unit]
    const percent = unit === 'percent'
    if (points.length < 2) return null
    const top = niceMax(Math.max(...points.map((p) => p.value)), percent)
    const x = (i: number) => (i / (points.length - 1)) * W
    const y = (v: number) => H - (v / top) * H
    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
    const area = `${line}L${W},${H}L0,${H}Z`
    const when = (at: number) =>
        new Date(at).toLocaleString('en-KE', {
            timeZone: 'Africa/Nairobi',
            ...(timeFormat === 'time' ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
        })

    function pick(e: React.PointerEvent<SVGSVGElement>) {
        const r = e.currentTarget.getBoundingClientRect()
        const i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))
        setHover(Math.min(points.length - 1, Math.max(0, i)))
    }

    const h = hover === null ? null : points[hover]
    const left = hover === null ? 0 : (hover / (points.length - 1)) * 100

    return (
        <figure className="space-y-2">
            <div className="relative pl-10">
                {/* y axis: three recessive gridlines, labelled in HTML so the text never stretches */}
                {[1, 0.5, 0].map((f) => (
                    <span
                        key={f}
                        className="absolute left-0 w-9 -translate-y-1/2 text-right text-[11px] tabular-nums text-muted-foreground"
                        style={{ top: `${(1 - f) * 100}%` }}
                    >
                        {format(top * f)}
                    </span>
                ))}
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    preserveAspectRatio="none"
                    className="block h-40 w-full touch-none overflow-visible text-primary"
                    role="img"
                    aria-label={`${title}, ${when(points[0].at)} to ${when(points.at(-1)!.at)}`}
                    onPointerMove={pick}
                    onPointerDown={pick}
                    onPointerLeave={() => setHover(null)}
                >
                    {[0, 0.5, 1].map((f) => (
                        <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                    ))}
                    <path d={area} fill="currentColor" opacity={0.08} />
                    <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    {h && hover !== null && (
                        <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                    )}
                </svg>
                {h && (
                    <>
                        {/* the marker is HTML so it stays round when the SVG stretches */}
                        <span
                            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary"
                            style={{ left: `calc(2.5rem + (100% - 2.5rem) * ${left / 100})`, top: `${(1 - h.value / top) * 100}%` }}
                        />
                        <div
                            className="pointer-events-none absolute -top-2 z-10 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[12px] shadow-sm"
                            style={{
                                left: `calc(2.5rem + (100% - 2.5rem) * ${left / 100})`,
                                transform: `translate(${left > 70 ? '-100%' : left < 30 ? '0' : '-50%'}, -100%)`,
                            }}
                        >
                            <span className="font-medium tabular-nums text-foreground">{format(h.value)}</span>
                            <span className="ml-2 text-muted-foreground">{when(h.at)}</span>
                        </div>
                    </>
                )}
            </div>
            <div className="flex justify-between pl-10 text-[11px] text-muted-foreground">
                <span>{when(points[0].at)}</span>
                <span>{when(points.at(-1)!.at)}</span>
            </div>
            <details className="pl-10 text-[13px]">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Show as a table</summary>
                <div className="mt-2 max-h-56 overflow-y-auto rounded-md border border-border">
                    <table className="w-full text-left">
                        <thead className="sticky top-0 bg-muted text-[12px] text-muted-foreground">
                            <tr><th className="px-3 py-1.5 font-medium">Time (EAT)</th><th className="px-3 py-1.5 text-right font-medium">{title}</th></tr>
                        </thead>
                        <tbody>
                            {[...points].reverse().map((p) => (
                                <tr key={p.at} className="border-t border-border">
                                    <td className="px-3 py-1 text-muted-foreground">{when(p.at)}</td>
                                    <td className="px-3 py-1 text-right tabular-nums">{format(p.value)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </details>
        </figure>
    )
}
