'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { Field, TextInput } from '@mcloud/ui/kit/form'
import { cn } from '@mcloud/ui/utils'
import { PAGE_TEMPLATES, type PageTemplate } from '@mcloud/verticals'
import { slugFromTitle, uniqueSlug } from '@/lib/page-slug-logic'
import { PageSketch } from './sketch'

const TEMPLATE_ICONS: Record<PageTemplate['id'], string> = {
    blank: 'note_add',
    about: 'auto_stories',
    contact: 'chat',
    faq: 'quiz',
    landing: 'sell',
}

/**
 * Starts a new page: pick a template, name it, create. The page is a draft until the
 * merchant publishes it, so nothing reaches the live site from here. Mounted only while
 * open, so it always starts fresh.
 */
export default function AddPageDialog({
    taken, sectionLabel, onCreate, onClose,
}: {
    /** Addresses already used, so the preview of the new address is the one it will get. */
    taken: readonly string[]
    /** A section type's name, to show what each template contains. */
    sectionLabel: (type: string) => string
    onCreate: (template: PageTemplate, title: string) => void
    onClose: () => void
}) {
    const ref = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    const [picked, setPicked] = useState<PageTemplate>(PAGE_TEMPLATES[0])
    const [title, setTitle] = useState(PAGE_TEMPLATES[0].title)
    /** Once the merchant types a title, picking another template no longer replaces it. */
    const [typed, setTyped] = useState(false)

    useEffect(() => {
        const d = ref.current
        if (d && !d.open) d.showModal()
    }, [])

    const name = title.trim() || picked.title
    const address = uniqueSlug(slugFromTitle(name), taken)

    return (
        <dialog
            ref={ref}
            aria-labelledby="add-page-title"
            onCancel={(e) => { e.preventDefault(); onClose() }}
            onClick={(e) => { if (e.target === ref.current) onClose() }}
            className="m-auto w-[min(46rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
        >
            <header className="flex items-center justify-between border-b border-border px-5 py-3">
                <h2 id="add-page-title" className="text-[1rem] font-semibold">Add a page</h2>
                <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
                    <Icon name="close" size={16} />
                </Button>
            </header>
            <form
                method="dialog"
                onSubmit={(e) => { e.preventDefault(); onCreate(picked, name) }}
            >
                <div className="max-h-[65vh] overflow-y-auto p-5">
                    <p className="mb-3 text-[0.8125rem] font-medium text-muted-foreground">Start from</p>
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Page template">
                        {PAGE_TEMPLATES.map((t) => {
                            const on = t.id === picked.id
                            return (
                                <li key={t.id}>
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={on}
                                        onClick={() => { setPicked(t); if (!typed) setTitle(t.title) }}
                                        title={t.sections.map((s) => sectionLabel(s.type)).join(' · ')}
                                        className={cn(
                                            'flex h-full w-full flex-col rounded-lg border p-2 text-left transition-colors',
                                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                                            on ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/40',
                                        )}
                                    >
                                        <PageSketch types={t.sections.map((s) => s.type)} className="rounded-md ring-1 ring-border/60" />
                                        <span className="mt-2 flex items-center gap-1.5 px-0.5 text-[0.875rem] font-medium">
                                            <Icon name={TEMPLATE_ICONS[t.id]} size={15} className={on ? 'text-primary' : 'text-muted-foreground'} />
                                            {t.name}
                                        </span>
                                        <span className="mt-0.5 px-0.5 text-[0.75rem] leading-snug text-muted-foreground">{t.description}</span>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                    <Field label="Page title" htmlFor={titleId} hint={<>Address: /p/{address}. You can change it later.</>} className="mt-5">
                        <TextInput
                            id={titleId}
                            value={title}
                            maxLength={80}
                            onChange={(e) => { setTitle(e.target.value); setTyped(true) }}
                        />
                    </Field>
                </div>
                <footer className="flex items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
                    <span className="text-[0.8125rem] text-muted-foreground">New pages start as drafts.</span>
                    <span className="flex gap-2">
                        <Button type="button" onClick={onClose}>Cancel</Button>
                        <Button type="submit" variant="primary">Create page</Button>
                    </span>
                </footer>
            </form>
        </dialog>
    )
}
