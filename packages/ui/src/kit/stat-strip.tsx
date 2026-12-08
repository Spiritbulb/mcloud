import type { ReactNode } from 'react'
import { cn } from '../utils'
import { Skeleton } from './skeleton'
import { deltaTone, formatDelta, percentChange } from './ui-logic'

/**
 * A row of headline numbers sharing one border, divided by hairlines (the Vercel / Cloudflare
 * pattern), instead of a card per number. `gap-px` over a border-coloured background draws the
 * dividers, so they stay correct however the grid wraps.
 */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div className={cn('grid gap-px overflow-hidden rounded-lg border border-border bg-border', className)}>
            {children}
        </div>
    )
}

export function Stat({
    label,
    value,
    current,
    previous,
    hint,
    loading,
}: {
    label: string
    value: string
    /** With `previous`, shows the change between the two. */
    current?: number
    previous?: number
    hint?: ReactNode
    /** Shows a placeholder where the number goes; the label stays so the strip keeps its shape. */
    loading?: boolean
}) {
    const pct = current !== undefined && previous !== undefined ? percentChange(current, previous) : undefined
    return (
        <div className="bg-card p-4" aria-busy={loading || undefined}>
            <p className="text-[0.8125rem] text-muted-foreground">{label}</p>
            {loading ? (
                <Skeleton className="mt-2.5 h-5 w-20" />
            ) : (
                <div className="mt-1 flex items-baseline gap-2">
                    <p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">{value}</p>
                    {pct !== undefined && pct !== null && <Delta pct={pct} />}
                </div>
            )}
            {hint && !loading && <p className="mt-1 text-[0.8125rem] text-muted-foreground">{hint}</p>}
        </div>
    )
}

const DELTA_COLOR = {
    up: 'text-emerald-600 dark:text-emerald-400',
    down: 'text-red-600 dark:text-red-400',
    flat: 'text-muted-foreground',
}

/** "+12%" coloured by direction. `goodWhen="down"` flips it for things like refunds or errors. */
export function Delta({ pct, goodWhen = 'up' }: { pct: number | null; goodWhen?: 'up' | 'down' }) {
    const tone = deltaTone(pct)
    const colour =
        tone === 'flat' ? DELTA_COLOR.flat : (tone === 'up') === (goodWhen === 'up') ? DELTA_COLOR.up : DELTA_COLOR.down
    return <span className={cn('text-[0.8125rem] font-medium tabular-nums', colour)}>{formatDelta(pct)}</span>
}
