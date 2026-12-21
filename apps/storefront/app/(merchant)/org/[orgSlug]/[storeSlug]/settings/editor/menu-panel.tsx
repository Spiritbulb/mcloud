'use client'

import { useState } from 'react'
import { Icon } from '@mcloud/ui/kit/icon'
import { cn } from '@mcloud/ui/utils'
import { menuMoveTo, type EditorPage, type PageOp } from './page-ops'
import { usePageActions } from './page-actions'
import { IconAction } from './section-content'

/**
 * The site's menu: the pages in it, in menu order (Home always first), then pages kept
 * out of it. Drag to reorder or to move a page in or out of the menu. Opened from the
 * Header row of the section list.
 */
export default function MenuPanel({
    pages, saved, current, onOpen, onOp, onBack,
}: {
    pages: EditorPage[]
    /** The pages as last saved: a page that is live warns before its address changes. */
    saved: EditorPage[]
    current: string
    onOpen: (id: string) => void
    onOp: (op: PageOp) => void
    onBack: () => void
}) {
    const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null)
    const { trigger, dialogs } = usePageActions({ pages, saved, onOp })

    const inMenu = pages.filter((p) => p.showInNav)
    const outOfMenu = pages.filter((p) => !p.showInNav)

    /** Drop the dragged page onto `target` (a page) or onto the end of a group. */
    function drop(target: EditorPage | null, toMenu: boolean) {
        const from = pages.find((p) => p.id === drag?.id)
        setDrag(null)
        if (!from || from.slug === '' || target?.id === from.id) return
        if (from.showInNav !== toMenu) onOp({ op: 'menu', id: from.id, inNav: toMenu })
        if (target) {
            const to = pages.findIndex((p) => p.id === target.id)
            if (to > 0) onOp({ op: 'move', id: from.id, to })
        }
    }

    function row(p: EditorPage) {
        const home = p.slug === ''
        const dropHere = drag && drag.over === p.id && drag.id !== p.id
        return (
            <li
                key={p.id}
                draggable={!home}
                onDragStart={(e) => { setDrag({ id: p.id, over: null }); e.dataTransfer.effectAllowed = 'move' }}
                onDragOver={(e) => { if (drag && !home) { e.preventDefault(); if (drag.over !== p.id) setDrag({ ...drag, over: p.id }) } }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(p, p.showInNav) }}
                onDragEnd={() => setDrag(null)}
                className={cn(
                    'group relative flex items-center gap-1 rounded-md border pr-1 transition-colors',
                    p.id === current ? 'border-border bg-muted/60' : 'border-transparent hover:border-border hover:bg-muted/40',
                    drag?.id === p.id && 'opacity-40',
                    dropHere && 'shadow-[0_-2px_0_0_var(--color-primary)]',
                )}
            >
                <span
                    className={cn('grid h-10 w-6 shrink-0 place-items-center text-muted-foreground/60', !home && 'cursor-grab active:cursor-grabbing')}
                    title={home ? 'Home is always first' : undefined}
                    aria-hidden
                >
                    <Icon name={home ? 'lock' : 'drag_indicator'} size={home ? 14 : 16} />
                </span>
                <button
                    type="button"
                    onClick={() => onOpen(p.id)}
                    aria-current={p.id === current ? 'page' : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                >
                    <Icon name={home ? 'home' : 'description'} size={16} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                        <span className="block truncate text-[0.875rem] font-medium">{p.title}</span>
                        <span className="block truncate text-[0.75rem] text-muted-foreground">{home ? '/' : `/p/${p.slug}`}</span>
                    </span>
                    {!p.isPublished && (
                        <span className="ml-auto shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[0.6875rem] font-medium text-amber-700 dark:text-amber-300">Draft</span>
                    )}
                </button>
                {!home && (
                    // Reordering by tap or keyboard, so the menu never depends on dragging (phones).
                    <>
                        <MoveButton pages={pages} page={p} dir={-1} onOp={onOp} />
                        <MoveButton pages={pages} page={p} dir={1} onOp={onOp} />
                    </>
                )}
                {trigger(p)}
            </li>
        )
    }

    /** A group is also a drop target for its end; "Not in the menu" shows only when it has pages or a drag is on. */
    function group(title: string, list: EditorPage[], toMenu: boolean) {
        if (!list.length && !(drag && !toMenu)) return null
        return (
            <section
                onDragOver={(e) => { if (drag) e.preventDefault() }}
                onDrop={(e) => { e.preventDefault(); drop(null, toMenu) }}
            >
                <h3 className="mb-1.5 px-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
                {list.length ? (
                    <ol className="space-y-0.5">{list.map(row)}</ol>
                ) : (
                    <p className="rounded-md border border-dashed border-primary/60 px-3 py-3 text-[0.8125rem] text-muted-foreground">
                        Drop here to take it out of the menu. It stays reachable by its address.
                    </p>
                )}
            </section>
        )
    }

    return (
        <>
            <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-1.5">
                <IconAction icon="arrow_back" label="Back to sections" onClick={onBack} className="h-8 w-8" />
                <h2 className="min-w-0 flex-1 truncate pl-1 text-[0.875rem] font-semibold">Menu</h2>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
                <p className="px-1 text-[0.8125rem] text-muted-foreground">The pages in your site&apos;s menu, in order. Drag to rearrange.</p>
                {group('In the menu', inMenu, true)}
                {group('Not in the menu', outOfMenu, false)}
            </div>
            {dialogs}
        </>
    )
}

function MoveButton({ pages, page, dir, onOp }: { pages: EditorPage[]; page: EditorPage; dir: -1 | 1; onOp: (op: PageOp) => void }) {
    const to = menuMoveTo(pages, page.id, dir)
    return (
        <IconAction
            icon={dir < 0 ? 'arrow_upward' : 'arrow_downward'}
            label={`Move ${page.title} ${dir < 0 ? 'up' : 'down'}`}
            disabled={to === null}
            onClick={() => { if (to !== null) onOp({ op: 'move', id: page.id, to }) }}
        />
    )
}
