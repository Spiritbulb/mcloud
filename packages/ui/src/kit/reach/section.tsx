import { Children, type ReactNode } from 'react'
import { cn } from '../../utils'

/**
 * Reach's grouped list: a small caption, then a rounded card whose rows are divided by hairlines.
 * Mirrors the Reach app's Section.
 */
export function Section({ caption, action, className, children }: {
    caption?: string
    /** Right of the caption, e.g. a "Hide" button. */
    action?: ReactNode
    className?: string
    children: ReactNode
}) {
    const rows = Children.toArray(children).filter(Boolean)
    if (rows.length === 0) return null
    return (
        <section className={cn('space-y-2', className)}>
            {(caption || action) && (
                <div className="flex items-center justify-between gap-3 px-1">
                    {caption && <h2 className="text-[0.875rem] font-bold uppercase tracking-wide text-muted-foreground">{caption}</h2>}
                    {action && <div className="shrink-0 text-[0.875rem]">{action}</div>}
                </div>
            )}
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{rows}</div>
        </section>
    )
}
