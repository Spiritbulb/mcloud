'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@mcloud/ui/kit/icon'
import { cn } from '@mcloud/ui/utils'
import { PLAN_LIMITS, nextPlan, type Plan } from '@mcloud/merchant/plans'
import { PLAN_NAMES } from '@/lib/section-plans'
import type { EditorPage, PageOp } from './page-ops'
import { usePageActions } from './page-actions'

/**
 * The page being edited, in the top bar. Opens a list of every page with its actions,
 * Add page, and the way into the menu order. The one place to choose a page.
 */
export default function PagePicker({
    pages, saved, current, plan, onOpen, onOp, onAdd, onArrange,
}: {
    pages: EditorPage[]
    saved: EditorPage[]
    current: string
    plan: Plan
    onOpen: (id: string) => void
    onOp: (op: PageOp) => void
    onAdd: () => void
    /** Opens the Menu view (the order of pages in the site's menu). */
    onArrange: () => void
}) {
    const [open, setOpen] = useState(false)
    const root = useRef<HTMLDivElement>(null)
    const { trigger, dialogs } = usePageActions({ pages, saved, onOp, onAction: () => setOpen(false) })

    useEffect(() => {
        if (!open) return
        function onDown(e: PointerEvent) {
            if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
        }
        function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('pointerdown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('pointerdown', onDown)
            document.removeEventListener('keydown', onKey)
        }
    }, [open])

    const page = pages.find((p) => p.id === current)
    const atLimit = pages.length >= PLAN_LIMITS[plan].pages
    const upgrade = nextPlan(plan)

    return (
        <div ref={root} className="relative min-w-0">
            <button
                type="button"
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                    'flex h-8 min-w-0 max-w-[16rem] items-center gap-2 rounded-md border px-2.5 text-[0.875rem] font-medium transition-colors',
                    open ? 'border-border bg-muted' : 'border-border/60 hover:border-border hover:bg-muted/60',
                )}
            >
                <Icon name={page?.slug ? 'description' : 'home'} size={16} className="shrink-0 text-muted-foreground" />
                <span className="truncate">{page?.title ?? 'Home'}</span>
                {page && !page.isPublished && (
                    <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[0.6875rem] font-medium text-amber-700 dark:text-amber-300">Draft</span>
                )}
                <Icon name="expand_more" size={16} className="shrink-0 text-muted-foreground" />
            </button>

            {open && (
                <div className="absolute left-0 top-10 z-40 w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-card shadow-xl">
                    <p className="px-3 pb-1 pt-2.5 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Pages</p>
                    <ul className="max-h-[min(24rem,60vh)] overflow-y-auto px-1.5 pb-1.5">
                        {pages.map((p) => {
                            const home = p.slug === ''
                            const here = p.id === current
                            return (
                                <li key={p.id} className={cn('group flex items-center gap-1 rounded-md pr-1', here ? 'bg-muted' : 'hover:bg-muted/60')}>
                                    <button
                                        type="button"
                                        aria-current={here ? 'page' : undefined}
                                        onClick={() => { onOpen(p.id); setOpen(false) }}
                                        className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left"
                                    >
                                        <Icon name={home ? 'home' : 'description'} size={16} className="shrink-0 text-muted-foreground" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-[0.875rem] font-medium">{p.title}</span>
                                            <span className="block truncate text-[0.75rem] text-muted-foreground">{home ? '/' : `/p/${p.slug}`}</span>
                                        </span>
                                        {!p.isPublished && (
                                            <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[0.6875rem] font-medium text-amber-700 dark:text-amber-300">Draft</span>
                                        )}
                                        {p.isPublished && !p.showInNav && (
                                            <span className="shrink-0 rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">Not in menu</span>
                                        )}
                                    </button>
                                    {trigger(p)}
                                </li>
                            )
                        })}
                    </ul>
                    <div className="space-y-0.5 border-t border-border p-1.5">
                        <button
                            type="button"
                            onClick={() => { setOpen(false); onAdd() }}
                            className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-[0.875rem] font-medium hover:bg-muted/60"
                        >
                            <Icon name="add" size={16} className="text-muted-foreground" />
                            Add page
                            {atLimit && upgrade && (
                                <span className="ml-auto rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">{PLAN_NAMES[upgrade]}</span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setOpen(false); onArrange() }}
                            className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-[0.875rem] hover:bg-muted/60"
                        >
                            <Icon name="menu" size={16} className="text-muted-foreground" />
                            Arrange the menu
                        </button>
                        {atLimit && upgrade && (
                            <p className="px-2 pb-1 pt-1.5 text-[0.75rem] text-muted-foreground">
                                Your plan includes {PLAN_LIMITS[plan].pages} pages. You can try more here; saving them needs {PLAN_NAMES[upgrade]}.
                            </p>
                        )}
                    </div>
                </div>
            )}
            {dialogs}
        </div>
    )
}
