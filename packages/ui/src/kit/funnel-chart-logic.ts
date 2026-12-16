// Geometry for FunnelChart (funnel-chart.tsx): one column per step on a shared count axis, with a
// soft band joining each column's top to the next so the drop between steps reads as the funnel's
// shape. Pure and tested (funnel-chart-logic.test.ts); the component only draws what this returns.

export type FunnelDatum = {
    /** Count for the step; null when the step isn't measured yet (no column is drawn). */
    value: number | null
}

export type FunnelLayout = {
    /** Plot area inside the chart's own box. */
    plot: { left: number; top: number; right: number; bottom: number }
    /** One band per step: the hover/hit slot, the column inside it, and the column's top. */
    bands: { x: number; width: number; colX: number; colWidth: number; top: number; height: number }[]
    /** Polygons joining consecutive measured columns (top edge to top edge, down to the baseline). */
    links: { from: number; to: number; points: string; lost: number }[]
    /** Y-axis ticks: value and its y. */
    ticks: { value: number; y: number }[]
}

export const FUNNEL_COLUMN_MAX = 24

/** Clean tick step for a max: 1, 2 or 5 times a power of ten, aiming at about `target` ticks. */
export function niceStep(max: number, target = 4): number {
    if (!(max > 0)) return 1
    const raw = max / target
    const pow = 10 ** Math.floor(Math.log10(raw))
    const f = raw / pow
    const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
    return Math.max(1, nice * pow)
}

export function funnelLayout(
    data: readonly FunnelDatum[],
    size: { width: number; height: number },
    pad: { left: number; top: number; right: number; bottom: number } = { left: 40, top: 28, right: 8, bottom: 56 },
): FunnelLayout {
    const plot = {
        left: pad.left,
        top: pad.top,
        right: Math.max(pad.left + 1, size.width - pad.right),
        bottom: Math.max(pad.top + 1, size.height - pad.bottom),
    }
    const plotH = plot.bottom - plot.top
    const max = Math.max(0, ...data.map((d) => d.value ?? 0))
    const step = niceStep(max)
    const axisMax = Math.max(step, Math.ceil(max / step) * step)
    const y = (v: number) => plot.bottom - (v / axisMax) * plotH

    const n = Math.max(1, data.length)
    const slot = (plot.right - plot.left) / n
    const colWidth = Math.max(4, Math.min(FUNNEL_COLUMN_MAX, slot * 0.4))

    const bands = data.map((d, i) => {
        const x = plot.left + i * slot
        const colX = x + (slot - colWidth) / 2
        const top = d.value === null ? plot.bottom : y(d.value)
        return { x, width: slot, colX, colWidth, top, height: plot.bottom - top }
    })

    const links: FunnelLayout['links'] = []
    for (let i = 0; i + 1 < data.length; i++) {
        const a = data[i].value
        const b = data[i + 1].value
        if (a === null || b === null) continue
        const l = bands[i]
        const r = bands[i + 1]
        // From the right edge of one column to the left edge of the next, leaving a 2px surface gap.
        const x1 = l.colX + l.colWidth + 2
        const x2 = r.colX - 2
        if (x2 <= x1) continue
        const pts = [
            [x1, l.top], [x2, r.top], [x2, plot.bottom], [x1, plot.bottom],
        ].map(([px, py]) => `${round(px)},${round(py)}`).join(' ')
        links.push({ from: i, to: i + 1, points: pts, lost: Math.max(0, a - b) })
    }

    const ticks: FunnelLayout['ticks'] = []
    for (let v = 0; v <= axisMax; v += step) ticks.push({ value: v, y: y(v) })

    return { plot, bands, links, ticks }
}

/** Axis label: in full under 10,000 (9,500), compact above (12K, 1.2M). */
export function compactCount(n: number): string {
    if (n < 10_000) return n.toLocaleString('en-US')
    if (n < 1_000_000) return `${Math.round(n / 1000)}K`
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

function round(n: number): number {
    return Math.round(n * 10) / 10
}
