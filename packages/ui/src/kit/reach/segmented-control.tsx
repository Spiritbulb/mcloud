'use client'

import { useRef, type KeyboardEvent } from 'react'
import { cn } from '../../utils'
import { nextSegment } from './segmented-logic'

/** A few mutually exclusive choices side by side (a radio group), e.g. Auto / Light / Dark. */
export function SegmentedControl<T extends string>({ label, options, value, onChange, className }: {
    /** Read by screen readers; the visible label is the caller's. */
    label: string
    options: readonly { value: T; label: string }[]
    value: T
    onChange: (value: T) => void
    className?: string
}) {
    const refs = useRef<(HTMLButtonElement | null)[]>([])
    const current = options.findIndex((o) => o.value === value)

    const onKeyDown = (e: KeyboardEvent) => {
        const next = nextSegment(options.length, current, e.key)
        if (next === null) return
        e.preventDefault()
        onChange(options[next].value)
        refs.current[next]?.focus()
    }

    return (
        <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={cn('inline-flex rounded-full border border-border bg-muted p-1', className)}>
            {options.map((o, i) => {
                const on = i === current
                return (
                    <button
                        key={o.value}
                        ref={(el) => { refs.current[i] = el }}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={on || (current < 0 && i === 0) ? 0 : -1}
                        onClick={() => onChange(o.value)}
                        className={cn(
                            'rounded-full px-4 py-1.5 text-[0.875rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {o.label}
                    </button>
                )
            })}
        </div>
    )
}
