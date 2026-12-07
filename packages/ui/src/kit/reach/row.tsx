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
 * One line in a Reach Section: an icon in a soft circle, a title and subtitle, an optional value,
 * and a chevron when it goes somewhere. A link with `href`, a button with `onClick`, plain otherwise.
 */
export function Row({ icon, tone = 'default', title, subtitle, value, href, external, onClick }: {
    /** Material Symbols name. */
    icon?: string
    tone?: keyof typeof TONE
    title: ReactNode
    subtitle?: ReactNode
    value?: ReactNode
    href?: string
    /** Opens in a new tab (another site or app). */
    external?: boolean
    onClick?: () => void
}) {
    const interactive = !!(href || onClick)
    const body = (
        <>
            {icon && (
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', TONE[tone])}>
                    <Icon name={tone === 'done' ? 'check' : icon} size={20} />
                </span>
            )}
            <span className="min-w-0 flex-1">
                <span className={cn('block text-[1.0625rem] font-semibold text-foreground', tone === 'done' && 'text-muted-foreground line-through decoration-1')}>{title}</span>
                {subtitle && <span className="mt-0.5 block text-[0.9375rem] text-muted-foreground">{subtitle}</span>}
            </span>
            {value && <span className="shrink-0 text-[1rem] font-semibold tabular-nums text-foreground">{value}</span>}
            {interactive && <Icon name={external ? 'open_in_new' : 'chevron_right'} size={18} className="shrink-0 text-muted-foreground" />}
        </>
    )
    const cls = cn('flex w-full items-center gap-4 px-5 py-4 text-left', interactive && 'transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none')

    if (href && external) return <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{body}</a>
    if (href) return <Link href={href} className={cls}>{body}</Link>
    if (onClick) return <button type="button" onClick={onClick} className={cls}>{body}</button>
    return <div className={cls}>{body}</div>
}
