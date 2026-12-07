import type { ReactNode } from 'react'
import Link from 'next/link'
import { buttonClass } from './button'
import { Icon } from './icon'

export type AttentionEntry = {
    id: string
    icon: string
    title: ReactNode
    detail?: string
    href: string
    /** Label shown as a button-styled chip. The whole row is the link, so it is not interactive itself. */
    action?: string
}

/** Amber "needs attention" list, or a one-line all-clear message when there is nothing to show. */
export function AttentionList({ title = 'Needs attention', items, clearMessage }: { title?: string; items: AttentionEntry[]; clearMessage: string }) {
    if (items.length === 0) {
        return (
            <p className="flex items-center gap-2 text-[0.875rem] text-muted-foreground">
                <Icon name="check_circle" size={16} className="text-emerald-600 dark:text-emerald-400" />
                {clearMessage}
            </p>
        )
    }
    return (
        <section aria-label={title} className="overflow-hidden rounded-lg border border-amber-300/70 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/[0.06]">
            <h2 className="px-4 pt-3 pb-1 font-sans text-[0.8125rem] font-medium text-amber-800 dark:text-amber-300">{title}</h2>
            <ul className="divide-y divide-amber-300/50 dark:divide-amber-500/20">
                {items.map((a) => (
                    <li key={a.id}>
                        <Link href={a.href} className="group flex items-center gap-3 px-4 py-2.5 text-[0.875rem] transition-colors hover:bg-amber-100/60 dark:hover:bg-amber-500/10">
                            <Icon name={a.icon} size={18} className="text-amber-700 dark:text-amber-300" />
                            <span className="min-w-0 flex-1 text-foreground">
                                {a.title}
                                {a.detail && <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{a.detail}</span>}
                            </span>
                            {a.action ? (
                                <span className={buttonClass('primary', 'sm')}>{a.action}</span>
                            ) : (
                                <Icon name="arrow_forward" size={16} className="text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                            )}
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}
