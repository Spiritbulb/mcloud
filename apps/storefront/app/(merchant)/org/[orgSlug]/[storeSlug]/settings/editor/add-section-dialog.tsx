'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { pickerGroups } from './section-picker-logic'
import { SectionSketch } from './sketch'

/** `plan`: the plan this section needs, shown as a badge when it is above the store's. */
export type SectionChoice = { type: string; label: string; description?: string; plan?: string }

/**
 * Picks the kind of section to insert, each shown as a small drawing of how it looks,
 * grouped by what it is for. Opened from the sidebar or from ＋ in the preview. The pick
 * lands in the page straight away, so the preview shows the real thing.
 */
export default function AddSectionDialog({
    open, choices, onPick, onClose,
}: {
    open: boolean
    choices: SectionChoice[]
    onPick: (type: string) => void
    onClose: () => void
}) {
    const ref = useRef<HTMLDialogElement>(null)
    const search = useRef<HTMLInputElement>(null)
    const [query, setQuery] = useState('')
    useEffect(() => {
        const d = ref.current
        if (!d) return
        if (open && !d.open) {
            d.showModal()
            search.current?.focus()
        }
        if (!open && d.open) d.close()
    }, [open])

    const groups = pickerGroups(choices, query)
    // The search starts empty each time the picker opens.
    const close = () => { setQuery(''); onClose() }
    const pick = (type: string) => { setQuery(''); onPick(type) }

    return (
        <dialog
            ref={ref}
            aria-labelledby="add-section-title"
            onCancel={(e) => { e.preventDefault(); close() }}
            onClick={(e) => { if (e.target === ref.current) close() }}
            className="m-0 h-[100dvh] max-h-none w-full max-w-none bg-card p-0 text-foreground backdrop:bg-black/50 sm:m-auto sm:h-[min(44rem,calc(100dvh-4rem))] sm:w-[min(48rem,calc(100vw-2rem))] sm:rounded-xl sm:border sm:border-border sm:shadow-2xl"
        >
            <div className="flex h-full flex-col">
                <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3">
                    <h2 id="add-section-title" className="text-[1rem] font-semibold">Add a section</h2>
                    <label className="relative ml-auto flex w-full max-w-[16rem] items-center">
                        <span className="sr-only">Search sections</span>
                        <Icon name="search" size={16} className="pointer-events-none absolute left-2.5 text-muted-foreground" />
                        <input
                            ref={search}
                            type="search"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search: reviews, map, sale…"
                            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-2 text-[0.875rem] placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none"
                        />
                    </label>
                    <Button variant="ghost" size="sm" aria-label="Close" onClick={close}>
                        <Icon name="close" size={16} />
                    </Button>
                </header>
                <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
                    {groups.length === 0 && (
                        <p className="py-10 text-center text-[0.875rem] text-muted-foreground">No section matches &ldquo;{query}&rdquo;.</p>
                    )}
                    {groups.map((g) => (
                        <section key={g.id} aria-labelledby={`add-section-${g.id}`}>
                            <h3 id={`add-section-${g.id}`} className="mb-2.5 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">{g.title}</h3>
                            <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
                                {g.choices.map((c) => (
                                    <li key={c.type}>
                                        <button
                                            type="button"
                                            onClick={() => pick(c.type)}
                                            className="group flex h-full w-full flex-col rounded-lg border border-border p-2 text-left transition-[border-color,box-shadow] hover:border-primary hover:shadow-md focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                        >
                                            <SectionSketch type={c.type} className="rounded-md ring-1 ring-border/60" />
                                            <span className="mt-2 flex items-center gap-1.5 px-0.5 text-[0.875rem] font-medium">
                                                <Icon name={SECTION_ICONS[c.type] ?? 'view_agenda'} size={15} className="shrink-0 text-muted-foreground" />
                                                <span className="min-w-0 truncate">{c.label}</span>
                                                {c.plan && <span className="ml-auto shrink-0 rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">{c.plan}</span>}
                                            </span>
                                            {c.description && <span className="mt-0.5 line-clamp-2 px-0.5 text-[0.75rem] leading-snug text-muted-foreground">{c.description}</span>}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            </div>
        </dialog>
    )
}

/** Material Symbols name per section type, shared with the section list. */
export const SECTION_ICONS: Record<string, string> = {
    hero: 'view_carousel',
    collections: 'category',
    featured: 'star',
    'all-products': 'grid_view',
    gallery: 'photo_library',
    services: 'design_services',
    story: 'auto_stories',
    columns: 'view_column',
    faq: 'quiz',
    testimonials: 'format_quote',
    contact: 'chat',
    location: 'location_on',
    logos: 'verified',
    video: 'smart_display',
    promo: 'sell',
    'shop-look': 'center_focus_strong',
    signup: 'contact_mail',
}
