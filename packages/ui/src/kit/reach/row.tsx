import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '../../utils'
import { Icon } from '../icon'

const TONE = {
    default: 'bg-muted text-foreground',
    highlight: 'bg-[rgb(var(--highlight))] text-[rgb(var(--highlight-foreground))]',
    done: 'bg-primary/10 text-primary',
} as const

/**
 * One line in a Reach Section: an icon in a soft circle (or any `leading` node), a title and subtitle, an optional
 * value, and a chevron when it goes somewhere. A link with `href`, a button with `onClick`, plain otherwise.
 * With `action` (e.g. a button), the clickable part and the action are siblings, never one inside the other; on a
 * phone the action takes the full width under the text.
 */
export function Row({ id, icon, leading, tone = 'default', title, subtitle, value, href, external, onClick, expanded, action }: {
    /** Anchor id on the row's root, for links that scroll to it. */
    id?: string
    /** Material Symbols name. */
    icon?: string
    /** Replaces the icon circle, e.g. product thumbnails. */
    leading?: ReactNode
    tone?: keyof typeof TONE
    title: ReactNode
    subtitle?: ReactNode
    value?: ReactNode
    href?: string
    /** Opens in a new tab (another site or app). */
    external?: boolean
    onClick?: () => void
    /** For a row whose click opens something under it: sets aria-expanded on the clickable part. */
    expanded?: boolean
    action?: ReactNode
}) {
    const interactive = !!(href || onClick)
    const body = (
        <>
            {leading ?? (icon && (
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', TONE[tone])}>
                    <Icon name={tone === 'done' ? 'check' : icon} size={20} />
                </span>
            ))}
            <span className="min-w-0 flex-1">
                <span className={cn('block text-[1.0625rem] font-semibold text-foreground', tone === 'done' && 'text-muted-foreground line-through decoration-1')}>{title}</span>
                {subtitle && <span className="mt-0.5 block text-[0.9375rem] text-muted-foreground">{subtitle}</span>}
            </span>
            {value && <span className="shrink-0 text-[1rem] font-semibold tabular-nums text-foreground">{value}</span>}
            {expanded !== undefined
                // Opens under itself: a down chevron, not "goes somewhere".
                ? <Icon name={expanded ? 'expand_less' : 'expand_more'} size={20} className="shrink-0 text-muted-foreground" />
                : interactive && !action && <Icon name={external ? 'open_in_new' : 'chevron_right'} size={18} className="shrink-0 text-muted-foreground" />}
        </>
    )
    const hover = 'transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none'
    const cls = cn('flex w-full items-center gap-4 px-5 py-4 text-left', interactive && hover)

    const clickable = (className: string) => {
        if (href && external) return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{body}</a>
        if (href) return <Link href={href} className={className}>{body}</Link>
        if (onClick) return <button type="button" onClick={onClick} aria-expanded={expanded} className={className}>{body}</button>
        return <div className={className}>{body}</div>
    }

    if (action) {
        return (
            <div id={id} className={cn('flex w-full items-center gap-x-4 gap-y-3 px-5 py-4 max-md:flex-wrap', interactive && 'transition-colors hover:bg-muted/50')}>
                {clickable('flex min-w-0 flex-1 items-center gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
                <div className="shrink-0 max-md:w-full max-md:[&>*]:w-full">{action}</div>
            </div>
        )
    }
    if (id) return <div id={id}>{clickable(cls)}</div>
    return clickable(cls)
}
