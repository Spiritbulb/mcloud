'use client'

import { useId, useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Field, TextInput } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { cn } from '@mcloud/ui/utils'
import { PLAN_LIMITS, nextPlan, type Plan } from '@mcloud/merchant/plans'
import { PLAN_NAMES } from '@/lib/section-plans'
import { addressError } from '@/lib/page-slug-logic'
import type { EditorPage, PageOp } from './page-ops'
import { IconAction } from './section-content'

type Editing =
    | { kind: 'rename'; page: EditorPage; value: string }
    | { kind: 'address'; page: EditorPage; value: string }
    | { kind: 'delete'; page: EditorPage }

/**
 * The site's pages, as the menu will show them: "In the menu" in menu order (Home always
 * first), then pages kept out of it. Drag to reorder or to move a page in or out of the menu.
 */
export default function PagesPanel({
    pages, saved, current, plan, onOpen, onOp, onAdd,
}: {
    pages: EditorPage[]
    /** The pages as last saved: a page that is live warns before its address changes. */
    saved: EditorPage[]
    current: string
    plan: Plan
    onOpen: (id: string) => void
    onOp: (op: PageOp) => void
    onAdd: () => void
}) {
    const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null)
    const [menuFor, setMenuFor] = useState<string | null>(null)
    const [editing, setEditing] = useState<Editing | null>(null)
    const fieldId = useId()

    const inMenu = pages.filter((p) => p.showInNav)
    const outOfMenu = pages.filter((p) => !p.showInNav)
    const atLimit = pages.length >= PLAN_LIMITS[plan].pages
    const upgrade = nextPlan(plan)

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
        const live = p.isPublished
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
                    p.id === current ? 'border-border bg-muted/60' : 'border-transparent bg-card hover:border-border hover:bg-muted/40',
                    drag?.id === p.id && 'opacity-40',
                    dropHere && 'shadow-[0_-2px_0_0_var(--color-primary)]',
                )}
            >
                <span className={cn('grid h-9 w-5 place-items-center text-muted-foreground/60', home ? 'invisible' : 'cursor-grab active:cursor-grabbing')} aria-hidden>
                    <Icon name="drag_indicator" size={16} />
                </span>
                <button
                    type="button"
                    onClick={() => onOpen(p.id)}
                    aria-current={p.id === current ? 'page' : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                >
                    <Icon name={home ? 'home' : 'description'} size={16} className="text-muted-foreground" />
                    <span className="min-w-0">
                        <span className="block truncate text-[0.875rem] font-medium">{p.title}</span>
                        <span className="block truncate text-[0.75rem] text-muted-foreground">{home ? '/' : `/p/${p.slug}`}</span>
                    </span>
                    {!live && (
                        <span className="ml-auto shrink-0 rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">Draft</span>
                    )}
                </button>
                <span className="relative">
                    <IconAction icon="more_vert" label={`${p.title} options`} onClick={() => setMenuFor(menuFor === p.id ? null : p.id)} />
                    {menuFor === p.id && (
                        <PageMenu
                            page={p}
                            onClose={() => setMenuFor(null)}
                            onRename={() => setEditing({ kind: 'rename', page: p, value: p.title })}
                            onAddress={() => setEditing({ kind: 'address', page: p, value: p.slug })}
                            onDuplicate={() => onOp({ op: 'duplicate', id: p.id, newId: crypto.randomUUID() })}
                            onPublish={() => onOp({ op: 'publish', id: p.id, published: !p.isPublished })}
                            onMenu={() => onOp({ op: 'menu', id: p.id, inNav: !p.showInNav })}
                            onDelete={() => setEditing({ kind: 'delete', page: p })}
                        />
                    )}
                </span>
            </li>
        )
    }

    function group(title: string, list: EditorPage[], toMenu: boolean, empty: string) {
        return (
            <section
                onDragOver={(e) => { if (drag) e.preventDefault() }}
                onDrop={(e) => { e.preventDefault(); drop(null, toMenu) }}
                className="rounded-md"
            >
                <h3 className="mb-1.5 px-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
                {list.length ? (
                    <ol className="space-y-1">{list.map(row)}</ol>
                ) : (
                    <p className={cn('rounded-md border border-dashed px-3 py-3 text-[0.8125rem] text-muted-foreground', drag ? 'border-primary/60' : 'border-border')}>{empty}</p>
                )}
            </section>
        )
    }

    const taken = (except: EditorPage) => pages.filter((p) => p.id !== except.id).map((p) => p.slug)
    const wasLive = (p: EditorPage) => saved.find((s) => s.id === p.id)?.isPublished === true
    const editError = editing?.kind === 'address'
        ? addressError(editing.value, taken(editing.page))
        : editing?.kind === 'rename' && !editing.value.trim() ? 'A page needs a title.' : null

    return (
        <div className="space-y-5">
            {group('In the menu', inMenu, true, 'Drag a page here to add it to the menu.')}
            {group('Not in the menu', outOfMenu, false, 'Pages here are still reachable by their address, but not listed in the menu.')}

            <div>
                <Button className="w-full" onClick={onAdd}>
                    <Icon name="add" size={16} />
                    Add page
                    {atLimit && upgrade && (
                        <span className="rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">{PLAN_NAMES[upgrade]}</span>
                    )}
                </Button>
                {atLimit && upgrade && (
                    <p className="mt-2 text-[0.8125rem] text-muted-foreground">
                        Your plan includes {PLAN_LIMITS[plan].pages} pages. You can try more here; saving them needs {PLAN_NAMES[upgrade]}.
                    </p>
                )}
            </div>

            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                Click a page to edit it. New pages start as drafts: publish one to put it on your site.
            </p>

            <ConfirmDialog
                open={editing?.kind === 'rename' || editing?.kind === 'address'}
                tone="primary"
                title={editing?.kind === 'address' ? 'Change address' : 'Rename page'}
                description={editing?.kind === 'address' && wasLive(editing.page)
                    ? `Links you have already shared to /p/${editing.page.slug} will stop working.`
                    : undefined}
                confirmLabel={editing?.kind === 'address' ? 'Change address' : 'Rename'}
                confirmDisabled={!!editError}
                onCancel={() => setEditing(null)}
                onConfirm={() => {
                    if (!editing || editError) return
                    if (editing.kind === 'rename') onOp({ op: 'rename', id: editing.page.id, title: editing.value.trim() })
                    if (editing.kind === 'address') onOp({ op: 'reslug', id: editing.page.id, slug: editing.value })
                    setEditing(null)
                }}
            >
                {(editing?.kind === 'rename' || editing?.kind === 'address') && (
                    <Field
                        label={editing.kind === 'address' ? 'Address' : 'Title'}
                        htmlFor={fieldId}
                        error={editError}
                        hint={editing.kind === 'address' ? `Your page will be at /p/${editing.value || '…'}` : undefined}
                    >
                        <TextInput
                            id={fieldId}
                            value={editing.value}
                            maxLength={editing.kind === 'address' ? 60 : 80}
                            invalid={!!editError}
                            onChange={(e) => setEditing({ ...editing, value: editing.kind === 'address' ? e.target.value.toLowerCase() : e.target.value })}
                        />
                    </Field>
                )}
            </ConfirmDialog>

            <ConfirmDialog
                open={editing?.kind === 'delete'}
                title={editing?.kind === 'delete' ? `Delete ${editing.page.title}?` : 'Delete page?'}
                description="The page and its sections are removed when you save. You can undo this until then."
                confirmLabel="Delete page"
                onCancel={() => setEditing(null)}
                onConfirm={() => {
                    if (editing?.kind === 'delete') onOp({ op: 'delete', id: editing.page.id })
                    setEditing(null)
                }}
            />
        </div>
    )
}

/** A page's actions. Home can only be renamed: its address, menu place and publishing are fixed. */
function PageMenu({
    page, onClose, onRename, onAddress, onDuplicate, onPublish, onMenu, onDelete,
}: {
    page: EditorPage
    onClose: () => void
    onRename: () => void
    onAddress: () => void
    onDuplicate: () => void
    onPublish: () => void
    onMenu: () => void
    onDelete: () => void
}) {
    const home = page.slug === ''
    const items: { icon: string; label: string; run: () => void; danger?: boolean }[] = [
        { icon: 'edit', label: 'Rename', run: onRename },
        ...(home ? [] : [
            { icon: 'link', label: 'Change address', run: onAddress },
            { icon: 'content_copy', label: 'Duplicate', run: onDuplicate },
            page.isPublished
                ? { icon: 'unpublished', label: 'Unpublish', run: onPublish }
                : { icon: 'publish', label: 'Publish', run: onPublish },
            ...(page.isPublished
                ? [page.showInNav
                    ? { icon: 'visibility_off', label: 'Remove from menu', run: onMenu }
                    : { icon: 'menu', label: 'Add to menu', run: onMenu }]
                : []),
            { icon: 'delete', label: 'Delete', run: onDelete, danger: true },
        ]),
    ]
    return (
        <div
            role="menu"
            aria-label={`${page.title} options`}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onClose() }}
            onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
            className="absolute right-0 top-8 z-20 w-48 rounded-md border border-border bg-card p-1 shadow-lg"
        >
            {items.map((it, i) => (
                <button
                    key={it.label}
                    type="button"
                    role="menuitem"
                    // The first item takes focus, so a click outside (blur) closes the menu.
                    autoFocus={i === 0}
                    onClick={() => { onClose(); it.run() }}
                    className={cn(
                        'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[0.8125rem] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
                        it.danger && 'text-red-700 dark:text-red-300',
                    )}
                >
                    <Icon name={it.icon} size={15} />
                    {it.label}
                </button>
            ))}
        </div>
    )
}
