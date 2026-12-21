'use client'

import { useRef } from 'react'
import { cn } from '@mcloud/ui/utils'
import { SectionSketch } from './sketch'

export type LayoutOption = { value: string; label: string; badge?: string }

/**
 * A section's Layout choice as drawings rather than names: a radio group of tiles, two
 * per row. Arrow keys move between them, as in any radio group.
 */
export default function LayoutTiles({
    label, type, options, value, onChange,
}: {
    label: string
    /** The section type, to find each option's drawing. */
    type: string
    options: readonly LayoutOption[]
    value: string
    onChange: (value: string) => void
}) {
    const refs = useRef<(HTMLButtonElement | null)[]>([])
    const current = Math.max(0, options.findIndex((o) => o.value === value))

    function onKey(e: React.KeyboardEvent, i: number) {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
        if (!step) return
        e.preventDefault()
        const next = (i + step + options.length) % options.length
        onChange(options[next].value)
        refs.current[next]?.focus()
    }

    return (
        <fieldset>
            <legend className="mb-2 text-[0.8125rem] font-medium">{label}</legend>
            <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
                {options.map((o, i) => {
                    const on = i === current
                    return (
                        <button
                            key={o.value}
                            ref={(n) => { refs.current[i] = n }}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            tabIndex={on ? 0 : -1}
                            onClick={() => onChange(o.value)}
                            onKeyDown={(e) => onKey(e, i)}
                            className={cn(
                                'flex flex-col rounded-md border p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                on ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/40',
                            )}
                        >
                            <SectionSketch type={type} layout={o.value} className="ring-1 ring-border/50" />
                            <span className="mt-1.5 flex items-center gap-1 px-0.5 text-[0.75rem] font-medium leading-tight">
                                <span className="min-w-0 flex-1">{o.label}</span>
                                {o.badge && <span className="shrink-0 rounded-full border border-border px-1 text-[0.625rem] text-muted-foreground">{o.badge}</span>}
                            </span>
                        </button>
                    )
                })}
            </div>
        </fieldset>
    )
}
