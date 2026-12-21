'use client'

import { useId, useState } from 'react'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Field, TextInput } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { cn } from '@mcloud/ui/utils'
import { addressError } from '@/lib/page-slug-logic'
import type { EditorPage, PageOp } from './page-ops'
import { IconAction } from './section-content'

type Editing =
    | { kind: 'rename'; page: EditorPage; value: string }
    | { kind: 'address'; page: EditorPage; value: string }
    | { kind: 'delete'; page: EditorPage }

/**
 * A page's ⋯ menu and the dialogs it opens (rename, change address, delete), shared by the
 * page picker and the Menu view. `trigger(page)` renders the ⋯ button with its menu;
 * `dialogs` must be rendered once, outside any popover that closes on blur.
 */
export function usePageActions({
    pages, saved, onOp, onAction,
}: {
    pages: EditorPage[]
    /** The pages as last saved: a page that is live warns before its address changes. */
    saved: EditorPage[]
    onOp: (op: PageOp) => void
    /** Called when an action is chosen, so a surrounding popover can close. */
    onAction?: () => void
}) {
    const [menuFor, setMenuFor] = useState<string | null>(null)
    const [editing, setEditing] = useState<Editing | null>(null)
    const fieldId = useId()

    const taken = (except: EditorPage) => pages.filter((p) => p.id !== except.id).map((p) => p.slug)
    const wasLive = (p: EditorPage) => saved.find((s) => s.id === p.id)?.isPublished === true
    const editError = editing?.kind === 'address'
        ? addressError(editing.value, taken(editing.page))
        : editing?.kind === 'rename' && !editing.value.trim() ? 'A page needs a title.' : null

    function act(run: () => void) {
        setMenuFor(null)
        onAction?.()
        run()
    }

    function trigger(p: EditorPage) {
        return (
            <span className="relative">
                <IconAction icon="more_horiz" label={`${p.title} options`} onClick={() => setMenuFor(menuFor === p.id ? null : p.id)} />
                {menuFor === p.id && (
                    <PageMenu
                        page={p}
                        onClose={() => setMenuFor(null)}
                        onRename={() => act(() => setEditing({ kind: 'rename', page: p, value: p.title }))}
                        onAddress={() => act(() => setEditing({ kind: 'address', page: p, value: p.slug }))}
                        onDuplicate={() => act(() => onOp({ op: 'duplicate', id: p.id, newId: crypto.randomUUID() }))}
                        onPublish={() => act(() => onOp({ op: 'publish', id: p.id, published: !p.isPublished }))}
                        onMenu={() => act(() => onOp({ op: 'menu', id: p.id, inNav: !p.showInNav }))}
                        onDelete={() => act(() => setEditing({ kind: 'delete', page: p }))}
                    />
                )}
            </span>
        )
    }

    const dialogs = (
        <>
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
        </>
    )

    return { trigger, dialogs }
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
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}
            className="absolute right-0 top-8 z-50 w-48 rounded-md border border-border bg-card p-1 shadow-lg"
        >
            {items.map((it, i) => (
                <button
                    key={it.label}
                    type="button"
                    role="menuitem"
                    // The first item takes focus, so a click outside (blur) closes the menu.
                    autoFocus={i === 0}
                    // Before the blur: the click must land even when focus leaves a popover.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => it.run()}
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
