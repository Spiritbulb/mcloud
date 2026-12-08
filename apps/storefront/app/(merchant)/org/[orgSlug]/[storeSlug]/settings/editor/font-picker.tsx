'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Icon } from '@mcloud/ui/kit/icon'
import { cn } from '@mcloud/ui/utils'
import { FONT_CATALOG, FONT_CATEGORIES, inCatalog, searchFonts, typedFontName } from '@/lib/font-catalog-logic'
import { fontPreviewHref } from '@/lib/fonts'

/**
 * A font field: a button showing the chosen font in its own face, opening a searchable list
 * grouped by kind (sans serif, serif, display...) where every name is drawn in its font. Any
 * other Google Font can still be used: type its name and pick "Use ...". "Default" clears the
 * field, so the theme's default font applies again.
 */

const ALL_FONTS = FONT_CATEGORIES.flatMap((c) => FONT_CATALOG[c.id])

type Option = { key: string; label: string; value: string; face: string; group?: string }

export default function FontPicker({ label, value, fallback, onChange }: {
    label: string
    /** The saved name, or '' for "use the default". */
    value: string
    /** The default font, shown when the field is blank. */
    fallback: string
    onChange: (name: string) => void
}) {
    const [open, setOpen] = useState(false)
    const [opened, setOpened] = useState(false)
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const root = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const list = useRef<HTMLUListElement>(null)
    const id = useId()
    const shown = value || fallback

    const options = useMemo(() => {
        const out: Option[] = []
        if (!query.trim() && fallback) {
            out.push({ key: '__default', label: `Default (${fallback})`, value: '', face: fallback })
        }
        for (const g of searchFonts(query)) {
            for (const f of g.fonts) out.push({ key: f, label: f, value: f, face: f, group: g.label })
        }
        // Offered only when the list has nothing for the search: a half-typed "play" is not a font.
        const typed = typedFontName(query)
        if (typed && out.length === 0 && !inCatalog(typed)) {
            out.push({ key: '__typed', label: `Use "${typed}"`, value: typed, face: typed })
        }
        return out
    }, [query, fallback])

    // The trigger's own face loads always; the whole list's faces load the first time it opens.
    const triggerHref = fontPreviewHref([shown], shown)
    const listHref = opened ? fontPreviewHref([...ALL_FONTS, fallback], [...ALL_FONTS, 'Default', fallback].join('')) : null
    const typed = open && options.some((o) => o.key === '__typed') ? typedFontName(query) : null
    useStylesheet(triggerHref)
    useStylesheet(listHref)
    useStylesheet(useSettled(typed ? fontPreviewHref([typed], `Use "${typed}"`) : null, 400))

    useEffect(() => {
        if (!open) return
        const close = (e: MouseEvent) => {
            if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
        }
        document.addEventListener('mousedown', close)
        return () => document.removeEventListener('mousedown', close)
    }, [open])

    useEffect(() => {
        if (!open) return
        list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
    }, [active, open])

    const show = () => {
        setQuery('')
        // Start on the chosen font, so the list opens where the merchant is.
        const at = options.findIndex((o) => o.value === value)
        setActive(at < 0 ? 0 : at)
        setOpen(true)
        setOpened(true)
    }

    const pick = (o: Option) => {
        onChange(o.value)
        setOpen(false)
        trigger.current?.focus()
    }

    const onKey = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
        else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) pick(options[active]) }
        else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); trigger.current?.focus() }
    }

    return (
        <div ref={root} className="relative">
            <button
                ref={trigger}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={`${label}: ${value || `default (${fallback})`}`}
                onClick={() => (open ? setOpen(false) : show())}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-left text-[0.9375rem] hover:border-foreground/40"
            >
                <span className="truncate" style={{ fontFamily: `'${shown}', system-ui` }}>
                    {shown || 'Default'}
                    {!value && fallback && <span className="ml-1.5 font-sans text-[0.75rem] text-muted-foreground">default</span>}
                </span>
                <Icon name="expand_more" size={18} className="shrink-0 text-muted-foreground" />
            </button>

            {open && (
                <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-border bg-card shadow-lg">
                    <div className="border-b border-border p-1.5">
                        <input
                            autoFocus
                            role="combobox"
                            aria-expanded
                            aria-controls={`${id}-list`}
                            aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
                            aria-label={`Search fonts for ${label}`}
                            placeholder="Search fonts or type any Google Font"
                            value={query}
                            spellCheck={false}
                            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
                            onKeyDown={onKey}
                            className="h-8 w-full rounded border border-input bg-background px-2 text-[0.8125rem] outline-none focus:border-primary"
                        />
                    </div>
                    <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
                        {options.map((o, i) => (
                            <li key={o.key} role="presentation">
                                {o.group && o.group !== options[i - 1]?.group && (
                                    <p className="px-3 pb-1 pt-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">{o.group}</p>
                                )}
                                {o.key === '__typed' && <p className="px-3 pb-1 pt-2 text-[0.6875rem] text-muted-foreground">Not in the list. Check the name on fonts.google.com.</p>}
                                <div
                                    id={`${id}-${i}`}
                                    data-index={i}
                                    role="option"
                                    aria-selected={o.value === value}
                                    onMouseEnter={() => setActive(i)}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => pick(o)}
                                    className={cn(
                                        'flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-[1rem]',
                                        i === active && 'bg-muted',
                                    )}
                                >
                                    <span className="truncate" style={{ fontFamily: `'${o.face}', system-ui` }}>{o.label}</span>
                                    {o.value === value && <Icon name="check" size={16} className="shrink-0 text-primary" />}
                                </div>
                            </li>
                        ))}
                        {options.length === 0 && (
                            <li className="px-3 py-3 text-[0.8125rem] text-muted-foreground">No match. Font names use letters, numbers and spaces.</li>
                        )}
                    </ul>
                </div>
            )}
        </div>
    )
}

/**
 * Adds a stylesheet to <head> once (kept for the page's life, so reopening the list is
 * instant). Done in an effect rather than as a React <link precedence>, which would hold
 * each keystroke's render until Google answers and make the search box drop letters.
 */
function useStylesheet(href: string | null) {
    useEffect(() => {
        if (!href || document.head.querySelector(`link[data-font-preview="${CSS.escape(href)}"]`)) return
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = href
        link.dataset.fontPreview = href
        document.head.appendChild(link)
    }, [href])
}

/** `value` once it has stopped changing for `ms` (so a name being typed is fetched once, not per letter). */
function useSettled<T>(value: T, ms: number): T | null {
    const [settled, setSettled] = useState<T | null>(null)
    useEffect(() => {
        const t = setTimeout(() => setSettled(value), ms)
        return () => clearTimeout(t)
    }, [value, ms])
    return settled
}
