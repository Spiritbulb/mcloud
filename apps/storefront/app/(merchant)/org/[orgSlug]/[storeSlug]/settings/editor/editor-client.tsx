'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Button, buttonClass } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { cn } from '@mcloud/ui/utils'
import type { SettingField } from '@mcloud/verticals'
import type { Plan } from '@mcloud/merchant/plans'
import { COMMON_SECTION_SCHEMA, SECTION_REGISTRY, defaultSchemeFor } from '@/lib/sections'
import { THEME_SCHEMA } from '@/lib/theme-schema'
import { THEME_PRESETS, activePreset, type ThemePreset } from '@/lib/theme-presets'
import { STORE_THEMES, resolveThemeId, type StoreThemeId } from '@/lib/store-themes'
import { COLORS_MESSAGE, LAYOUT_MESSAGE } from '@/lib/layout-message'
import { draftSchemesParam, resolveScheme, type ColorSystem } from '@/lib/color-logic'
import { patchStoreSettings, savePages, updateStoreColors, updateStoreTheme } from '../actions'
import { reachLinks } from '@/lib/reach-links'
import { PLAN_NAMES } from '@/lib/section-plans'
import { planAllowsRequired } from '@mcloud/merchant/plans'
import {
    editorReducer, initEditor, isDocDirty, listFor, openSectionIndex, pagesChanges,
    remapIndex, sameValue, sectionsOf, settingsPatch, themePatch,
    type EditorAction, type EditorDoc, type EditorState, type Section,
} from './editor-state'
import { STORE_WIDE_SECTIONS, currentPageAfter, pageFromTemplate, type EditorPage, type PageOp } from './page-ops'
import PagePicker from './page-picker'
import MenuPanel from './menu-panel'
import AddPageDialog from './add-page-dialog'
import type { SectionOp } from './section-ops'
import type { ItemOp } from './item-ops'
import { seedSection } from './section-seeds-registry'
import { followSlideIndex } from './slide-follow'
import { withoutThemeParam } from './start-theme'
import SettingsFields from './settings-fields'
import SectionContent, { IconAction, hasSectionContent } from './section-content'
import ImagePicker from './image-picker'
import ColorsPanel from './colors-panel'
import AddSectionDialog, { SECTION_ICONS } from './add-section-dialog'
import PreviewFrame, { type Device, type PreviewHandle } from './preview-frame'
import { SketchColorsProvider, type SketchColors } from './sketch'
import type { PickImage } from './image-field'

type SectionDef = { label: string; description?: string; schema?: readonly SettingField[]; plan?: 'hobby' | 'pro' }

/**
 * A page's section `type` is whatever is stored in the DB, so it is a plain string.
 * Look it up leniently: an unknown type (a section retired from the registry) must
 * show as an inert entry, never crash the Editor.
 */
function sectionDef(type: string | undefined): SectionDef | undefined {
    if (!type) return undefined
    return (SECTION_REGISTRY as Record<string, SectionDef>)[type]
}

/** The sections a merchant may add. */
const ADDABLE = [
    'hero', 'collections', 'featured', 'all-products', 'services', 'gallery',
    'story', 'columns', 'faq', 'testimonials', 'contact', 'location',
    'logos', 'video', 'promo', 'shop-look', 'signup',
]

const THEME_GROUPS: { title: string; hint?: string; match: (id: string) => boolean }[] = [
    { title: 'Typography', match: (id) => id.endsWith('_font') || id === 'font_scale' },
    { title: 'Layout', match: (id) => id === 'border_radius' },
]

/** The document's colour system. The page always loads one (effectiveColorSystem), so this is never missing. */
function colorsOf(theme: Record<string, unknown>): ColorSystem {
    return theme.colors as ColorSystem
}

/**
 * useReducer, except the latest state is readable synchronously. Messages from the
 * preview arrive between renders; reading a render's `state` there would act on a
 * stale document (the bug behind "undo restored an old copy").
 */
function useEditorState(initial: EditorDoc) {
    const [state, setState] = useState(() => initEditor(initial))
    const ref = useRef(state)
    const dispatch = useCallback((action: EditorAction) => {
        const next = editorReducer(ref.current, action)
        if (next === ref.current) return
        ref.current = next
        setState(next)
    }, [])
    return [state, dispatch, ref as React.RefObject<EditorState>] as const
}

export default function EditorClient({
    slug, storeId, theme, pages: initialPages, previewToken, storefrontOrigin,
    storeSettings, liveUrl, startTheme, plan, orgSlug, storeName, storeIcon, backHref,
}: {
    storeName: string
    /** The store's icon or logo, beside its name in the top bar. */
    storeIcon: string | null
    /** Where the back arrow goes: the Store page. */
    backHref: string
    /** The store's plan: paid sections and layouts above it are marked, and Save refuses new ones. */
    plan: Plan
    orgSlug: string
    slug: string
    storeId: string
    theme: Record<string, unknown>
    /** Every page of the store, Home first. */
    pages: EditorPage[]
    previewToken: string
    storefrontOrigin: string
    /** stores.settings: hero slides, gallery photos ... */
    storeSettings: Record<string, unknown>
    liveUrl: string
    /** From the dashboard's Preview button: open with this layout as an unsaved edit. */
    startTheme?: StoreThemeId
}) {
    const [state, dispatch, stateRef] = useEditorState({ theme, pages: initialPages, settings: storeSettings })
    const doc = state.present
    const dirty = isDocDirty(state)

    /** What the left panel shows when no section is open: the page's sections, the menu, or the theme. */
    const [view, setView] = useState<'page' | 'menu' | 'theme'>('page')
    const [addingPage, setAddingPage] = useState(false)
    /** The page being edited. View state: switching pages is not an edit and never needs a save. */
    const [currentPage, setCurrentPage] = useState(initialPages[0]?.id ?? '')
    const [openSection, setOpenSection] = useState<number | null>(null)
    const [device, setDevice] = useState<Device>('desktop')
    /** Phones: the panel is a bottom sheet over the preview, shown only while this is true. */
    const [sheetOpen, setSheetOpen] = useState(false)
    const tapHint = useTapHint()
    const [saving, setSaving] = useState(false)
    const [justSaved, setJustSaved] = useState(false)
    const [errors, setErrors] = useState<string[]>([])
    /** Save was refused because the page adds something above the plan: the notice links to Billing. */
    const [needsPlan, setNeedsPlan] = useState(false)
    /** `undoAt`: the state version right after the removal; Undo is offered only until anything else changes. */
    const [toast, setToast] = useState<{ label: string; undoAt: number | null } | null>(null)
    const [addAt, setAddAt] = useState<number | null>(null)
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    const [picker, setPicker] = useState<{ value: string; apply: (url: string) => void } | null>(null)

    const preview = useRef<PreviewHandle>(null)
    /** Last scroll position the visible preview reported, replayed into the next one. */
    const scrollY = useRef(0)
    /** The hero slide being edited, so the preview shows it (and keeps showing it after a reload). */
    const activeSlide = useRef<number | null>(null)
    /** A section just added: the next preview scrolls to it instead of restoring the old position. */
    const revealSection = useRef<number | null>(null)

    // The open page can vanish under undo (an added page) or delete: fall back to Home.
    const pageId = currentPageAfter(doc.pages, currentPage)
    const page = doc.pages.find((p) => p.id === pageId)
    const sections = sectionsOf(doc, pageId)

    // An index can go stale under undo/redo, or its page can vanish: treat it as closed.
    const open = openSectionIndex(openSection, sections.length, pageId, currentPage)

    const pickImage: PickImage = useCallback((value, apply) => setPicker({ value, apply }), [])

    // ── Preview addressing ──────────────────────────────────────────────────────

    const buildSrc = useCallback((st: EditorState) => {
        const params = new URLSearchParams({ token: previewToken })
        const id = currentPageAfter(st.present.pages, currentPage)
        const now = st.present.pages.find((p) => p.id === id)
        const was = st.saved.pages.find((p) => p.id === id)
        if (now?.slug) params.set('page', now.slug)
        // Unsaved sections, and any page the storefront cannot find by its address yet (new or re-addressed).
        if (now && (!was || was.slug !== now.slug || !sameValue(was.sections, now.sections))) {
            params.set('preview', toBase64Url(JSON.stringify(now.sections)))
        }
        const patch = settingsPatch(st.saved.settings, st.present.settings)
        if (Object.keys(patch).length) params.set('settings', toBase64Url(JSON.stringify(patch)))
        // Colours are posted live; only a new page scheme or new scheme ids change what is rendered.
        const schemes = draftSchemesParam(colorsOf(st.saved.theme), colorsOf(st.present.theme))
        if (schemes) params.set('schemes', toBase64Url(JSON.stringify(schemes)))
        return `${storefrontOrigin}/store/${slug}/-preview?${params.toString()}`
    }, [previewToken, storefrontOrigin, slug, currentPage])

    const src = useMemo(() => buildSrc(state), [buildSrc, state])
    const [load, setLoad] = useState({ src, version: 0 })
    /** The draft the preview was last asked to show. */
    const requested = useRef(src)

    // Copy and structure need the page re-rendered server-side, so reload after a
    // short pause. The swap is invisible (PreviewFrame double-buffers).
    useEffect(() => {
        if (src === requested.current) return
        const t = setTimeout(() => {
            requested.current = src
            setLoad((l) => ({ src, version: l.version + 1 }))
        }, 300)
        return () => clearTimeout(t)
    }, [src])

    // Theme values are CSS custom properties: post them, no reload.
    const themeMessage = useCallback(() => {
        const values: Record<string, string> = {}
        for (const f of THEME_SCHEMA) {
            const v = stateRef.current.present.theme[f.id]
            const value = v === undefined || v === null || v === '' ? ('default' in f ? f.default : undefined) : v
            if (value !== undefined) values[cssVarName(f.id)] = String(value)
        }
        return { type: 'mcloud:theme', values }
    }, [stateRef])

    useEffect(() => { preview.current?.post(themeMessage()) }, [doc.theme, themeMessage])

    // Unsaved colours re-colour the preview live (components/store/layout-wrapper.tsx).
    const colorsMessage = useCallback(
        () => ({ type: COLORS_MESSAGE, system: colorsOf(stateRef.current.present.theme) }),
        [stateRef],
    )
    const colors = colorsOf(doc.theme)
    // The pickers' drawings wear the store's own (unsaved) page colours.
    const sketchColors = useMemo<SketchColors>(() => resolveScheme(colors, colors.page).colors, [colors])
    useEffect(() => { preview.current?.post(colorsMessage()) }, [colors, colorsMessage])

    // The nav and footer are drawn from the saved store, so the unsaved layout is posted
    // to the preview (lib/layout-message.ts). Home sections follow it via the draft settings.
    const themeId = resolveThemeId(doc.settings)
    const layoutMessage = useCallback(
        () => ({ type: LAYOUT_MESSAGE, themeId: resolveThemeId(stateRef.current.present.settings) }),
        [stateRef],
    )
    useEffect(() => { preview.current?.post(layoutMessage()) }, [themeId, layoutMessage])

    // Arriving from the dashboard's Preview: start on that layout, unsaved, so Save or
    // Discard is the merchant's choice. Once per mount.
    const started = useRef(false)
    useEffect(() => {
        if (started.current) return
        started.current = true
        if (!startTheme) return
        if (startTheme !== resolveThemeId(stateRef.current.saved.settings)) {
            dispatch({ type: 'setting', key: 'themeId', value: startTheme })
        }
        // Applied once; drop it so a reload after Save does not re-apply it.
        try { window.history.replaceState(window.history.state, '', withoutThemeParam(window.location.href)) } catch { /* the edit stands either way */ }
    }, [startTheme, dispatch, stateRef])

    // The preview outlines the open section, and scrolls to it when it is opened.
    const postSelect = useCallback((index: number | null, scroll: boolean) => {
        preview.current?.post({ type: 'mcloud:select-section', index: index ?? -1, scroll })
    }, [])

    function openSectionPanel(index: number) {
        setView('page')
        setOpenSection(index)
        postSelect(index, true)
    }

    /** Open another page: its sections in the rail and in the preview. Not an edit. */
    function switchPage(id: string) {
        if (id === pageId) return
        setCurrentPage(id)
        setOpenSection(null)
        setView('page')
        scrollY.current = 0
        activeSlide.current = null
    }

    function closeSectionPanel() {
        setOpenSection(null)
        postSelect(null, false)
    }

    /** Page the preview's carousel to a slide; remembered so the next preview opens on it. */
    const showSlide = useCallback((index: number) => {
        activeSlide.current = index
        preview.current?.post({ type: 'mcloud:show-slide', index })
    }, [])

    // ── Edits that touch structure ──────────────────────────────────────────────

    const sectionOp = useCallback((op: SectionOp) => {
        const id = currentPageAfter(stateRef.current.present.pages, currentPage)
        const before = sectionsOf(stateRef.current.present, id)
        if (op.op === 'delete' && before.length <= 1) {
            setToast({ label: 'A page needs at least one section.', undoAt: null })
            return
        }
        const action: EditorAction = op.op === 'add'
            ? { type: 'section-op', page: id, op, section: seedSection(op.sectionType) }
            : { type: 'section-op', page: id, op }
        dispatch(action)
        setOpenSection((i) => (i === null ? null : remapIndex(i, op)))
        if (op.op === 'delete') {
            const label = sectionDef(before[op.index]?.type)?.label ?? 'Section'
            setToast({ label: `${label} removed.`, undoAt: stateRef.current.version })
        }
    }, [dispatch, stateRef, currentPage])

    const pageOp = useCallback((op: PageOp) => {
        const before = stateRef.current.present.pages.find((p) => 'id' in op && p.id === op.id)
        dispatch({ type: 'page-op', op })
        if (op.op === 'delete' && before) {
            setToast({ label: `${before.title} deleted.`, undoAt: stateRef.current.version })
        }
    }, [dispatch, stateRef])

    const itemOp = useCallback((list: string, op: ItemOp) => {
        const before = listFor(list, stateRef.current.present.settings).length
        dispatch({ type: 'item-op', list, op })
        const after = listFor(list, stateRef.current.present.settings).length
        if (list === 'heroSlides') showSlide(followSlideIndex(op, after))
        if (op.op === 'delete' && after < before) {
            setToast({ label: list === 'heroSlides' ? 'Slide removed.' : 'Item removed.', undoAt: stateRef.current.version })
        }
    }, [dispatch, stateRef, showSlide])

    // Sidebar list edits go through itemOp too, so slide-follow and the undo toast apply.
    const sidebarDispatch = useCallback((action: EditorAction) => {
        if (action.type === 'item-op') itemOp(action.list, action.op)
        else dispatch(action)
    }, [dispatch, itemOp])

    // ── Saving ──────────────────────────────────────────────────────────────────

    // A ref, not the `saving` state: two quick Ctrl+S presses land before a re-render.
    const inFlight = useRef(false)
    const save = useCallback(async () => {
        const st = stateRef.current
        if (inFlight.current || !isDocDirty(st)) return
        const snapshot = st.present
        const base = st.saved

        inFlight.current = true
        setSaving(true)
        setErrors([])
        const ok = { error: null as string | null }
        const theme = themePatch(base.theme, snapshot.theme, THEME_SCHEMA)
        const settings = settingsPatch(base.settings, snapshot.settings)
        const changes = pagesChanges(base.pages, snapshot.pages)
        const pagesChanged = changes.upserts.length > 0 || changes.deletes.length > 0
        const colorsChanged = !sameValue(base.theme.colors, snapshot.theme.colors)
        setNeedsPlan(false)

        // Pages first, alone: they are checked as a whole (addresses, the page limit, paid
        // sections), and a refused save must change nothing, theme and settings included.
        if (pagesChanged) {
            const res = await savePages(slug, changes)
                .catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'Could not reach the server.', needsPlan: false }))
            if (res.error) {
                inFlight.current = false
                setSaving(false)
                setErrors([res.error])
                setNeedsPlan(!!res.needsPlan)
                return
            }
        }

        const [a, c, d] = await Promise.all([
            Object.keys(theme).length ? updateStoreTheme(slug, theme) : ok,
            Object.keys(settings).length ? patchStoreSettings(slug, settings) : ok,
            colorsChanged ? updateStoreColors(slug, snapshot.theme.colors) : ok,
        ]).catch((e: unknown) => {
            const failed = { error: e instanceof Error ? e.message : 'Could not reach the server.' }
            return [failed, failed, failed]
        })

        // Each part is marked saved only if its write succeeded; the draft is kept
        // on failure, so the merchant never loses what they typed.
        dispatch({ type: 'saved', snapshot, theme: !a.error, colors: !d.error, pages: true, settingsPatch: c.error ? null : settings })
        inFlight.current = false
        setSaving(false)
        const failed = [...new Set([a.error, c.error, d.error].filter((e): e is string => !!e))]
        if (failed.length) setErrors(failed)
        else {
            setJustSaved(true)
            setTimeout(() => setJustSaved(false), 2500)
        }
    }, [slug, dispatch, stateRef])

    /**
     * Publish the open draft page and save, in one step: what a merchant does when the page is
     * ready. A refused save (the plan's page limit) keeps the page marked to publish, with the
     * reason shown, so nothing they made is lost.
     */
    const publishPage = useCallback(async (id: string) => {
        dispatch({ type: 'page-op', op: { op: 'publish', id, published: true } })
        await save()
        const live = stateRef.current.saved.pages.find((p) => p.id === id)
        if (live?.isPublished) setToast({ label: `${live.title} is live on your site.`, undoAt: null })
    }, [dispatch, save, stateRef])

    const undo = useCallback(() => dispatch({ type: 'undo' }), [dispatch])
    const redo = useCallback(() => dispatch({ type: 'redo' }), [dispatch])

    // ── Messages from the preview ───────────────────────────────────────────────
    // The preview only displays, so it reports clicks, scroll and shortcuts. Every
    // value is checked, not trusted: the message comes from the framed storefront.

    function onPreviewMessage(data: Record<string, unknown>) {
        switch (data.type) {
            case 'mcloud:scroll':
                if (typeof data.y === 'number') scrollY.current = data.y
                return
            case 'mcloud:shortcut':
                if (data.key === 'save') void save()
                else if (data.key === 'undo') undo()
                else if (data.key === 'redo') redo()
                return
            case 'mcloud:section-click': {
                const index = data.index
                if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= sectionsOf(stateRef.current.present, currentPageAfter(stateRef.current.present.pages, currentPage)).length) return
                setView('page')
                setOpenSection(index as number)
                setSheetOpen(true)
                tapHint.dismiss()
                return
            }
        }
    }

    // A fresh preview page: replay what it cannot know (unsaved theme, scroll, outline).
    function onPreviewReady(post: (msg: Record<string, unknown>) => void, data: Record<string, unknown>) {
        post(themeMessage())
        post(layoutMessage())
        post(colorsMessage())
        // Scroll and outline belong to the bridge; the theme listener's announcement
        // may arrive before the bridge is listening.
        if (data.from !== 'bridge') return
        if (revealSection.current !== null) {
            post({ type: 'mcloud:select-section', index: revealSection.current, scroll: true })
            revealSection.current = null
            return
        }
        post({ type: 'mcloud:scroll-to', y: scrollY.current })
        // PreviewFrame always calls the latest render's handler, so `open` is current.
        if (open !== null) post({ type: 'mcloud:select-section', index: open, scroll: false })
        if (activeSlide.current !== null) post({ type: 'mcloud:show-slide', index: activeSlide.current })
    }

    // ── Keyboard, leaving with unsaved work, toast ──────────────────────────────

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (!(e.metaKey || e.ctrlKey) || e.altKey) return
            const k = e.key.toLowerCase()
            if (k === 's') {
                e.preventDefault()
                void save()
                return
            }
            // Inside a text box, undo belongs to the box.
            const t = e.target as HTMLElement | null
            if (t && (t.closest('input, textarea, select') || t.isContentEditable)) return
            if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
            else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo() }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [save, undo, redo])

    useEffect(() => {
        if (!dirty) return
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault()
            e.returnValue = ''
        }
        window.addEventListener('beforeunload', warn)
        return () => window.removeEventListener('beforeunload', warn)
    }, [dirty])

    useEffect(() => {
        if (!toast) return
        const t = setTimeout(() => setToast(null), 6000)
        return () => clearTimeout(t)
    }, [toast])

    // ── Render ──────────────────────────────────────────────────────────────────

    const addable = ADDABLE.map((type) => ({
        type,
        label: sectionDef(type)?.label ?? type,
        description: STORE_WIDE_SECTIONS.includes(type)
            ? `${sectionDef(type)?.description ?? ''} Same on every page.`.trim()
            : sectionDef(type)?.description,
        // Paid sections are offered to everyone (try before you buy), marked with the plan they need.
        plan: (() => {
            const need = sectionDef(type)?.plan
            return need && !planAllowsRequired(plan, need) ? PLAN_NAMES[need] : undefined
        })(),
    }))
    const canUndoToast = toast?.undoAt != null && toast.undoAt === state.version
    /** The open page is a draft: publishing it is the main action, everywhere it shows. */
    const isDraft = !!page && !page.isPublished

    return (
        <SketchColorsProvider value={sketchColors}>
        <div className="flex h-full min-h-0 flex-col bg-background">
            {/* ── Top bar ── */}
            <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-2 md:px-3">
                <a
                    href={backHref}
                    aria-label="Back to Store"
                    title="Back to Store"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    <Icon name="arrow_back" size={18} />
                </a>
                <div className="hidden min-w-0 items-center gap-2 pr-1 lg:flex">
                    {storeIcon ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a merchant upload on B2, not optimised by next/image
                        <img src={storeIcon} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" />
                    ) : (
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-muted text-[0.75rem] font-semibold" aria-hidden>
                            {storeName.slice(0, 1).toUpperCase()}
                        </span>
                    )}
                    <span className="max-w-[10rem] truncate text-[0.875rem] font-semibold">{storeName}</span>
                    <span className="text-muted-foreground/50" aria-hidden>/</span>
                </div>
                <PagePicker
                    pages={doc.pages}
                    saved={state.saved.pages}
                    current={pageId}
                    plan={plan}
                    onOpen={switchPage}
                    onOp={pageOp}
                    onAdd={() => setAddingPage(true)}
                    onArrange={() => { closeSectionPanel(); setView('menu'); setSheetOpen(true) }}
                />
                <div className="mx-auto hidden items-center rounded-md border border-border bg-muted/40 p-0.5 md:flex" role="group" aria-label="Preview size">
                    {(['desktop', 'tablet', 'mobile'] as const).map((d) => (
                        <button
                            key={d}
                            type="button"
                            aria-pressed={device === d}
                            title={d === 'desktop' ? 'Desktop' : d === 'tablet' ? 'Tablet' : 'Mobile'}
                            onClick={() => setDevice(d)}
                            className={cn(
                                'grid h-7 w-8 place-items-center rounded transition-colors',
                                device === d ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            <Icon name={d === 'desktop' ? 'desktop_windows' : d === 'tablet' ? 'tablet' : 'smartphone'} size={16} />
                        </button>
                    ))}
                </div>

                <div className="ml-auto flex items-center gap-1 md:ml-0">
                    <span className="flex">
                        <IconAction icon="undo" label="Undo (Ctrl+Z)" onClick={undo} disabled={state.past.length === 0} className="h-8 w-8" />
                        <IconAction icon="redo" label="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={state.future.length === 0} className="h-8 w-8" />
                    </span>
                    <span className="mx-2 hidden text-[0.8125rem] text-muted-foreground xl:inline" role="status">
                        {saving ? 'Saving…' : justSaved ? 'All changes saved' : dirty ? 'Unsaved changes' : ''}
                    </span>
                    <a href={liveUrl} target="_blank" rel="noreferrer" title="View site" className={cn(buttonClass('ghost'), 'hidden px-2.5 lg:inline-flex')}>
                        <Icon name="open_in_new" size={15} />
                        <span className="hidden xl:inline">View site</span>
                    </a>
                    <Button
                        variant="ghost"
                        aria-pressed={view === 'theme' && open === null}
                        title="Theme: layout, colours and fonts"
                        className={cn('hidden px-2.5 md:inline-flex', view === 'theme' && open === null && 'bg-muted')}
                        onClick={() => {
                            closeSectionPanel()
                            setView(view === 'theme' ? 'page' : 'theme')
                            setSheetOpen(true)
                        }}
                    >
                        <Icon name="palette" size={15} />
                        Theme
                    </Button>
                    {dirty && !saving && (
                        <Button variant="ghost" className="hidden md:inline-flex" onClick={() => setConfirmDiscard(true)}>Discard</Button>
                    )}
                    {isDraft ? (
                        <>
                            {/* A draft's main action is to publish it; saving it as a draft is the quiet one. */}
                            <Button variant="ghost" className="hidden md:inline-flex" onClick={() => void save()} disabled={!dirty || saving} title="Save draft (Ctrl+S)">
                                Save draft
                            </Button>
                            <Button variant="primary" className="hidden md:inline-flex" onClick={() => void publishPage(page.id)} disabled={saving} title="Publish this page and save">
                                {saving ? <Spinner size={13} /> : <Icon name="publish" size={15} />}
                                {saving ? 'Publishing…' : 'Publish'}
                            </Button>
                        </>
                    ) : (
                        <Button variant="primary" className="hidden md:inline-flex" onClick={() => void save()} disabled={!dirty || saving} title="Save (Ctrl+S)">
                            {saving ? <Spinner size={13} /> : justSaved && !dirty ? <Icon name="check" size={15} /> : null}
                            {saving ? 'Saving…' : justSaved && !dirty ? 'Saved' : 'Save'}
                        </Button>
                    )}
                </div>
            </header>

            {isDraft && (
                <div className="flex shrink-0 items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 md:px-4">
                    <Icon name="visibility_off" size={18} className="shrink-0 text-amber-700 dark:text-amber-300" />
                    <p className="min-w-0 flex-1 text-[0.8125rem] leading-snug">
                        <span className="font-semibold">{page.title} is a draft.</span>{' '}
                        <span className="text-muted-foreground">Visitors can&apos;t see it until you publish it.</span>
                    </p>
                    <Button variant="primary" size="sm" className="shrink-0" onClick={() => void publishPage(page.id)} disabled={saving}>
                        {saving ? <Spinner size={13} /> : <Icon name="publish" size={15} />}
                        Publish page
                    </Button>
                </div>
            )}

            {errors.length > 0 && (
                <div className="shrink-0 border-b border-border px-3 py-2">
                    <Notice tone="error">
                        <span className="font-medium">Not saved. </span>
                        {needsPlan && (
                            <a href={reachLinks(orgSlug, slug).billing} target="_blank" rel="noreferrer" className="float-right font-medium underline underline-offset-2">Go to Billing</a>
                        )}
                        {errors.length === 1 ? errors[0] : (
                            <span className="mt-1 block">
                                {errors.map((e) => <span key={e} className="block">{e}</span>)}
                            </span>
                        )}
                    </Notice>
                </div>
            )}

            <div className="flex min-h-0 flex-1">
                {/* ── Left panel: the page's sections, one section, the menu, or the theme ── */}
                <aside
                    aria-label="Edit"
                    className={cn(
                        'flex min-h-0 flex-col bg-card',
                        // Phones: a bottom sheet over the lower part of the page, so the change stays in sight.
                        'fixed inset-x-0 bottom-0 z-40 h-[72dvh] rounded-t-2xl border-t border-border shadow-[0_-8px_30px_rgb(0_0_0/0.3)]',
                        !sheetOpen && 'hidden',
                        // Laptops: a column on the left.
                        'md:static md:z-auto md:flex md:h-auto md:w-80 md:shrink-0 md:rounded-none md:border-r md:border-t-0 md:shadow-none',
                    )}
                >
                    <div className="relative flex h-6 shrink-0 items-start justify-center pt-2 md:hidden">
                        <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden />
                        <button
                            type="button"
                            aria-label="Close"
                            onClick={() => { closeSectionPanel(); setSheetOpen(false) }}
                            className="absolute right-1.5 top-0.5 grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-muted"
                        >
                            <Icon name="close" size={18} />
                        </button>
                    </div>
                    {open !== null ? (
                        <SectionPanel
                            key={open}
                            index={open}
                            page={pageId}
                            section={sections[open]}
                            count={sections.length}
                            settings={doc.settings}
                            colors={colors}
                            pickImage={pickImage}
                            storeId={storeId}
                            plan={plan}
                            dispatch={sidebarDispatch}
                            onShowRecord={(list, i) => { if (list === 'heroSlides') showSlide(i) }}
                            onBack={closeSectionPanel}
                            onOp={(op) => {
                                sectionOp(op)
                                if (op.op === 'move') postSelect(op.to, true)
                            }}
                        />
                    ) : view === 'menu' ? (
                        <MenuPanel
                            pages={doc.pages}
                            saved={state.saved.pages}
                            current={pageId}
                            onOpen={switchPage}
                            onOp={pageOp}
                            onBack={() => setView('page')}
                        />
                    ) : view === 'theme' ? (
                        <>
                            <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-1.5">
                                <IconAction icon="arrow_back" label="Back to sections" onClick={() => setView('page')} className="h-8 w-8" />
                                <h2 className="min-w-0 flex-1 truncate pl-1 text-[0.875rem] font-semibold">Theme</h2>
                            </div>
                            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
                                <LayoutPicker current={themeId} onPick={(id) => dispatch({ type: 'setting', key: 'themeId', value: id })} />
                                <PresetPicker
                                    theme={doc.theme}
                                    onPick={(p) => dispatch({ type: 'theme-set', values: { ...p.values, colors: p.colors } })}
                                />
                                <ColorsPanel
                                    system={colors}
                                    themeId={themeId}
                                    onChange={(system, key) => dispatch({ type: 'colors', system, key })}
                                />
                                {THEME_GROUPS.map((g) => (
                                    <section key={g.title}>
                                        <h3 className="mb-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">{g.title}</h3>
                                        {g.hint && <p className="-mt-1.5 mb-3 text-[0.8125rem] text-muted-foreground">{g.hint}</p>}
                                        <SettingsFields
                                            schema={THEME_SCHEMA.filter((f) => g.match(f.id))}
                                            values={doc.theme}
                                            pickImage={pickImage}
                                            onChange={(id, value) => dispatch({ type: 'theme', id, value })}
                                        />
                                    </section>
                                ))}
                                <p className="text-[0.8125rem] text-muted-foreground">Clear a font to go back to the theme default.</p>
                            </div>
                        </>
                    ) : (
                        <SectionList
                            sections={sections}
                            onOpen={openSectionPanel}
                            onOp={(op) => sectionOp(op)}
                            onAdd={() => setAddAt(sections.length)}
                            onMenu={() => setView('menu')}
                        />
                    )}
                </aside>

                {/* ── Preview: the page on a canvas ── */}
                <main className="relative min-w-0 flex-1 bg-muted p-2 md:p-6">
                    {previewToken ? (
                        <PreviewFrame
                            ref={preview}
                            src={load.src}
                            version={load.version}
                            origin={storefrontOrigin}
                            device={device}
                            onMessage={onPreviewMessage}
                            onReady={onPreviewReady}
                        />
                    ) : (
                        <div className="grid h-full place-items-center rounded-lg border border-dashed border-border bg-card/50">
                            <p className="max-w-xs text-center text-[0.875rem] text-muted-foreground">
                                The preview is unavailable right now. Your changes still save normally.
                            </p>
                        </div>
                    )}

                    {tapHint.show && !sheetOpen && (
                        <div className="absolute inset-x-0 bottom-4 z-20 flex justify-center px-4 md:hidden">
                            <p className="flex items-center gap-2 rounded-full bg-foreground py-2 pl-4 pr-1.5 text-[0.875rem] font-medium text-background shadow-lg">
                                <Icon name="touch_app" size={18} />
                                Tap anything on your page to change it
                                <button type="button" aria-label="Got it" onClick={tapHint.dismiss} className="grid h-7 w-7 place-items-center rounded-full hover:bg-background/15">
                                    <Icon name="close" size={15} />
                                </button>
                            </p>
                        </div>
                    )}

                    {toast && (
                        <div role="status" className="absolute bottom-8 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-md bg-foreground py-1.5 pl-3.5 pr-1.5 text-[0.875rem] text-background shadow-lg">
                            <span>{toast.label}</span>
                            {canUndoToast ? (
                                <button type="button" onClick={() => { undo(); setToast(null) }} className="h-7 rounded px-2.5 font-semibold hover:bg-background/15">
                                    Undo
                                </button>
                            ) : (
                                <button type="button" aria-label="Dismiss" onClick={() => setToast(null)} className="grid h-7 w-7 place-items-center rounded hover:bg-background/15">
                                    <Icon name="close" size={14} />
                                </button>
                            )}
                        </div>
                    )}
                </main>
            </div>

            {/* ── Phones: the actions, within thumb reach ── */}
            <nav aria-label="Editor" className="flex shrink-0 items-center gap-1 border-t border-border bg-card px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden">
                <BarButton
                    icon="view_agenda"
                    label="Sections"
                    active={sheetOpen && open === null && view === 'page'}
                    onClick={() => { closeSectionPanel(); setView('page'); setSheetOpen(true) }}
                />
                <BarButton icon="add_box" label="Add" onClick={() => setAddAt(sections.length)} />
                <BarButton
                    icon="palette"
                    label="Theme"
                    active={sheetOpen && open === null && view === 'theme'}
                    onClick={() => { closeSectionPanel(); setView('theme'); setSheetOpen(true) }}
                />
                <span className="ml-auto" />
                {isDraft ? (
                    <Button variant="primary" className="h-10 px-4" onClick={() => void publishPage(page.id)} disabled={saving}>
                        {saving ? <Spinner size={13} /> : <Icon name="publish" size={16} />}
                        {saving ? 'Publishing…' : 'Publish'}
                    </Button>
                ) : (
                    <Button variant="primary" className="h-10 px-4" onClick={() => void save()} disabled={!dirty || saving}>
                        {saving ? <Spinner size={13} /> : justSaved && !dirty ? <Icon name="check" size={16} /> : null}
                        {saving ? 'Saving…' : justSaved && !dirty ? 'Saved' : 'Save'}
                    </Button>
                )}
            </nav>
            {addingPage && (
                <AddPageDialog
                    taken={doc.pages.map((p) => p.slug)}
                    sectionLabel={(type) => sectionDef(type)?.label ?? type}
                    onClose={() => setAddingPage(false)}
                    onCreate={(template, title) => {
                        const created = pageFromTemplate(template, title, doc.pages.map((p) => p.slug), crypto.randomUUID(), seedSection)
                        setAddingPage(false)
                        pageOp({ op: 'add', page: created })
                        switchPage(created.id)
                    }}
                />
            )}
            <AddSectionDialog
                open={addAt !== null}
                choices={addable}
                onClose={() => setAddAt(null)}
                onPick={(type) => {
                    const at = addAt ?? sections.length
                    setAddAt(null)
                    sectionOp({ op: 'add', index: at, sectionType: type })
                    setView('page')
                    setOpenSection(at)
                    revealSection.current = at
                }}
            />

            {/* Mounted per pick, so it always opens on THAT slot's image. */}
            {picker && (
                <ImagePicker
                    value={picker.value}
                    storeId={storeId}
                    onPick={(url) => { picker.apply(url); setPicker(null) }}
                    onClose={() => setPicker(null)}
                />
            )}

            <ConfirmDialog
                open={confirmDiscard}
                title="Discard unsaved changes?"
                description="Everything since your last save goes back to how it was. You can still undo this."
                confirmLabel="Discard changes"
                onCancel={() => setConfirmDiscard(false)}
                onConfirm={() => {
                    dispatch({ type: 'discard' })
                    setErrors([])
                    setConfirmDiscard(false)
                }}
            />
        </div>
        </SketchColorsProvider>
    )
}

// ── Phones: the bottom bar and the first-visit hint ─────────────────────────────

function BarButton({ icon, label, onClick, active }: { icon: string; label: string; onClick: () => void; active?: boolean }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={cn(
                'flex h-12 min-w-[3.75rem] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[0.6875rem] font-medium transition-colors',
                active ? 'bg-muted text-foreground' : 'text-muted-foreground active:bg-muted',
            )}
        >
            <Icon name={icon} size={20} />
            {label}
        </button>
    )
}

const TAP_HINT_KEY = 'mc-editor-tap-hint'
const noSubscribe = () => () => {}

/**
 * "Tap anything on your page to change it", until the merchant dismisses it or taps a
 * section. Remembered on the device. The server never shows it, so the page hydrates
 * the same either way.
 */
function useTapHint() {
    const seen = useSyncExternalStore(
        noSubscribe,
        () => { try { return localStorage.getItem(TAP_HINT_KEY) === '1' } catch { return true } },
        () => true,
    )
    const [dismissed, setDismissed] = useState(false)
    const dismiss = useCallback(() => {
        setDismissed(true)
        try { localStorage.setItem(TAP_HINT_KEY, '1') } catch { /* private mode: it shows again next visit */ }
    }, [])
    return { show: !seen && !dismissed, dismiss }
}

// ── Sidebar: the section list ───────────────────────────────────────────────────

function SectionList({
    sections, onOpen, onOp, onAdd, onMenu,
}: {
    sections: Section[]
    onOpen: (index: number) => void
    onOp: (op: SectionOp) => void
    onAdd: () => void
    /** Opens the Menu view, from the Header row. */
    onMenu: () => void
}) {
    const [drag, setDrag] = useState<{ from: number; over: number | null } | null>(null)

    return (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <h3 className="mb-1.5 px-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Header</h3>
            <button
                type="button"
                onClick={onMenu}
                className="flex w-full items-center gap-2.5 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
            >
                <Icon name="menu" size={16} className="text-muted-foreground" />
                <span className="min-w-0 flex-1">
                    <span className="block text-[0.875rem] font-medium">Menu</span>
                    <span className="block text-[0.75rem] text-muted-foreground">The pages in your site&apos;s menu</span>
                </span>
                <Icon name="chevron_right" size={16} className="text-muted-foreground" />
            </button>

            <h3 className="mb-1.5 mt-5 px-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Sections</h3>
            <ol className="space-y-0.5">
                {sections.map((s, i) => {
                    const def = sectionDef(s.type)
                    const label = def?.label ?? s.type
                    const raw = typeof s.settings?.heading === 'string' ? s.settings.heading.trim() : ''
                    // A heading that only repeats the section's name says nothing new.
                    const heading = raw.toLowerCase() === label.toLowerCase() ? '' : raw
                    const isHidden = s.settings?.hidden === true
                    const dropHere = drag && drag.over === i && drag.from !== i
                    return (
                        <li
                            key={i}
                            draggable
                            onDragStart={(e) => { setDrag({ from: i, over: null }); e.dataTransfer.effectAllowed = 'move' }}
                            onDragOver={(e) => { if (drag) { e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }) } }}
                            onDrop={(e) => {
                                e.preventDefault()
                                if (drag && drag.from !== i) onOp({ op: 'move', index: drag.from, to: i })
                                setDrag(null)
                            }}
                            onDragEnd={() => setDrag(null)}
                            className={cn(
                                'group relative flex items-center gap-1 rounded-md border border-transparent pr-1 transition-colors hover:border-border hover:bg-muted/40 pointer-coarse:pl-2',
                                isHidden && 'opacity-60',
                                drag?.from === i && 'opacity-40',
                                dropHere && (drag!.from < i ? 'shadow-[0_2px_0_0_var(--color-primary)]' : 'shadow-[0_-2px_0_0_var(--color-primary)]'),
                            )}
                        >
                            <span className="grid h-9 w-5 cursor-grab place-items-center text-muted-foreground/60 active:cursor-grabbing pointer-coarse:hidden" aria-hidden>
                                <Icon name="drag_indicator" size={16} />
                            </span>
                            <button
                                type="button"
                                onClick={() => onOpen(i)}
                                onKeyDown={(e) => {
                                    // Keyboard reordering, since dragging needs a mouse.
                                    if (e.altKey && e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onOp({ op: 'move', index: i, to: i - 1 }) }
                                    if (e.altKey && e.key === 'ArrowDown' && i < sections.length - 1) { e.preventDefault(); onOp({ op: 'move', index: i, to: i + 1 }) }
                                }}
                                title="Alt+↑ / Alt+↓ to reorder"
                                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                            >
                                <Icon name={SECTION_ICONS[s.type] ?? 'view_agenda'} size={16} className="text-muted-foreground" />
                                <span className="min-w-0">
                                    <span className="block truncate text-[0.875rem] font-medium">{label}</span>
                                    {heading && <span className="block truncate text-[0.75rem] text-muted-foreground">{heading}</span>}
                                </span>
                                {isHidden && <Icon name="visibility_off" size={15} className="ml-auto text-muted-foreground" aria-label="Hidden" />}
                            </button>
                            {/* Shown on hover with a mouse; always shown on a touch screen, which has no hover. */}
                            <span className="flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                                {/* Reordering by tap, since dragging is unreliable on touch. */}
                                <IconAction icon="arrow_upward" label="Move up" disabled={i === 0} onClick={() => onOp({ op: 'move', index: i, to: i - 1 })} className="hidden pointer-coarse:grid" />
                                <IconAction icon="arrow_downward" label="Move down" disabled={i === sections.length - 1} onClick={() => onOp({ op: 'move', index: i, to: i + 1 })} className="hidden pointer-coarse:grid" />
                                <IconAction icon="content_copy" label="Duplicate section" onClick={() => onOp({ op: 'duplicate', index: i })} />
                                <IconAction icon="delete" label="Remove section" disabled={sections.length <= 1} onClick={() => onOp({ op: 'delete', index: i })} />
                            </span>
                        </li>
                    )
                })}
            </ol>
            <button
                type="button"
                onClick={onAdd}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border py-2.5 text-[0.875rem] font-medium text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-foreground"
            >
                <Icon name="add" size={16} />
                Add section
            </button>
            <p className="mt-3 px-1 text-[0.75rem] text-muted-foreground">Tip: click any section in the preview to edit it.</p>
        </div>
    )
}

// ── Sidebar: one section's settings ─────────────────────────────────────────────

function SectionPanel({
    page, index, section, count, settings, colors, pickImage, storeId, plan, dispatch, onShowRecord, onBack, onOp,
}: {
    plan: Plan
    /** The id of the page this section is on. */
    page: string
    index: number
    section: Section
    count: number
    settings: Record<string, unknown>
    colors: ColorSystem
    pickImage: PickImage
    storeId: string
    dispatch: (a: EditorAction) => void
    onShowRecord: (list: string, index: number) => void
    onBack: () => void
    onOp: (op: SectionOp) => void
}) {
    const def = sectionDef(section.type)
    const schema = def?.schema ?? []
    const content = hasSectionContent(section.type)

    return (
        <>
            <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-1.5">
                <IconAction icon="arrow_back" label="Back to sections" onClick={onBack} className="h-8 w-8" />
                <Icon name={SECTION_ICONS[section.type] ?? 'view_agenda'} size={16} className="ml-1 text-muted-foreground" />
                <h2 className="min-w-0 flex-1 truncate pl-1 text-[0.875rem] font-semibold">{def?.label ?? section.type}</h2>
                <IconAction icon="arrow_upward" label="Move up" disabled={index === 0} onClick={() => onOp({ op: 'move', index, to: index - 1 })} />
                <IconAction icon="arrow_downward" label="Move down" disabled={index === count - 1} onClick={() => onOp({ op: 'move', index, to: index + 1 })} />
                <IconAction icon="content_copy" label="Duplicate section" onClick={() => onOp({ op: 'duplicate', index })} />
            </div>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
                {STORE_WIDE_SECTIONS.includes(section.type) && (
                    <Notice tone="info">
                        {section.type === 'hero' ? 'These slides' : 'These photos'} are the same on every page. Editing them here changes them everywhere.
                    </Notice>
                )}
                {!def && (
                    <Notice tone="warning">This section type is no longer available. It still shows on your site; you can remove it.</Notice>
                )}
                <SettingsFields
                    schema={COMMON_SECTION_SCHEMA}
                    values={section.settings ?? {}}
                    colors={colors}
                    defaultScheme={defaultSchemeFor(section.type, colors, section.settings)}
                    pickImage={pickImage}
                    onChange={(field, value) => dispatch({ type: 'section-field', page, index, field, value })}
                />
                {schema.length > 0 && (
                    <SettingsFields
                        schema={schema}
                        values={section.settings ?? {}}
                        pickImage={pickImage}
                        storeId={storeId}
                        plan={plan}
                        sectionType={section.type}
                        onChange={(field, value, key) => dispatch({ type: 'section-field', page, index, field, value, key })}
                    />
                )}
                {content && (
                    <div className={cn(schema.length > 0 && 'border-t border-border pt-5')}>
                        <SectionContent type={section.type} settings={settings} dispatch={dispatch} pickImage={pickImage} onShowRecord={onShowRecord} />
                    </div>
                )}
                {def?.description && (
                    <p className="text-[0.8125rem] text-muted-foreground">{def.description}</p>
                )}
            </div>
            <div className="shrink-0 border-t border-border p-3">
                <Button variant="danger" className="w-full" disabled={count <= 1} onClick={() => { onOp({ op: 'delete', index }); onBack() }}>
                    <Icon name="delete" size={15} />
                    Remove section
                </Button>
            </div>
        </>
    )
}

// ── Sidebar: layout (store theme) ───────────────────────────────────────────────

/** A tiny sketch of each layout: hero, product row, footer. Decorative only. */
const THEME_THUMBS: Record<StoreThemeId, React.ReactNode> = {
    classic: (<><rect x="4" y="4" width="56" height="16" fill="currentColor" opacity=".25" /><rect x="8" y="9" width="20" height="6" fill="currentColor" opacity=".7" /><rect x="4" y="24" width="17" height="10" fill="currentColor" opacity=".35" /><rect x="23.5" y="24" width="17" height="10" fill="currentColor" opacity=".35" /><rect x="43" y="24" width="17" height="10" fill="currentColor" opacity=".35" /><rect x="4" y="37" width="56" height="3" fill="currentColor" opacity=".2" /></>),
    'classic-2': (<><rect x="4" y="4" width="56" height="18" fill="currentColor" opacity=".25" /><rect x="8" y="9" width="24" height="8" rx="1" fill="currentColor" opacity=".55" /><rect x="4" y="25" width="17" height="11" rx="1" fill="currentColor" opacity=".35" /><rect x="23.5" y="25" width="17" height="11" rx="1" fill="currentColor" opacity=".35" /><rect x="43" y="25" width="17" height="11" rx="1" fill="currentColor" opacity=".35" /><rect x="4" y="38" width="56" height="2" fill="currentColor" opacity=".2" /></>),
    studio: (<><rect x="0" y="0" width="64" height="22" fill="currentColor" opacity=".45" /><rect x="6" y="8" width="40" height="8" fill="currentColor" opacity=".9" /><rect x="0" y="23" width="21" height="12" fill="currentColor" opacity=".3" /><rect x="21.5" y="23" width="21" height="12" fill="currentColor" opacity=".38" /><rect x="43" y="23" width="21" height="12" fill="currentColor" opacity=".3" /><rect x="0" y="36" width="64" height="8" fill="currentColor" opacity=".85" /></>),
    soft: (<><rect x="6" y="3" width="52" height="5" rx="2.5" fill="currentColor" opacity=".3" /><rect x="4" y="10" width="56" height="14" rx="5" fill="currentColor" opacity=".22" /><rect x="22" y="14" width="20" height="6" rx="3" fill="currentColor" opacity=".6" /><rect x="4" y="27" width="17" height="10" rx="4" fill="currentColor" opacity=".32" /><rect x="23.5" y="27" width="17" height="10" rx="4" fill="currentColor" opacity=".32" /><rect x="43" y="27" width="17" height="10" rx="4" fill="currentColor" opacity=".32" /><rect x="4" y="39" width="56" height="5" rx="2.5" fill="currentColor" opacity=".2" /></>),
}

/**
 * Which theme draws the home page, nav and footer. A normal settings edit, so it is
 * undoable, previews before Save, and saves with everything else. Only released
 * themes are offered, plus whatever the store is on now so it is never hidden.
 */
function LayoutPicker({ current, onPick }: { current: StoreThemeId; onPick: (id: StoreThemeId) => void }) {
    const themes = STORE_THEMES.filter((t) => t.released || t.id === current)
    if (themes.length < 2) return null
    const active = STORE_THEMES.find((t) => t.id === current)
    const suggested = (active?.suggestedPresets ?? [])
        .map((id) => THEME_PRESETS.find((p) => p.id === id)?.name)
        .filter(Boolean)
    return (
        <section>
            <h3 className="mb-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Layout</h3>
            <div role="radiogroup" aria-label="Store layout" className="space-y-2">
                {themes.map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={current === t.id}
                        onClick={() => onPick(t.id)}
                        className={cn(
                            'flex w-full items-center gap-3 rounded-md border p-2 text-left transition-colors',
                            current === t.id ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/40',
                        )}
                    >
                        <svg viewBox="0 0 64 44" className="h-11 w-16 shrink-0 rounded bg-muted text-foreground" aria-hidden>
                            {THEME_THUMBS[t.id]}
                        </svg>
                        <span className="min-w-0">
                            <span className="block text-[0.875rem] font-medium">{t.name}</span>
                            <span className="block text-[0.75rem] leading-snug text-muted-foreground">{t.description}</span>
                        </span>
                    </button>
                ))}
            </div>
            {suggested.length > 0 && (
                <p className="mt-2 text-[0.8125rem] text-muted-foreground">Goes well with: {suggested.join(', ')}.</p>
            )}
        </section>
    )
}

// ── Sidebar: theme presets ──────────────────────────────────────────────────────

/**
 * One click sets every theme value and the colours. The active tile is derived from the document
 * (activePreset), so a hand-tweaked theme shows no tile selected, and Undo after a
 * pick restores every value at once (one `theme-set` step).
 */
function PresetPicker({ theme, onPick }: { theme: Record<string, unknown>; onPick: (preset: ThemePreset) => void }) {
    const active = activePreset(theme, colorsOf(theme))?.id ?? null
    return (
        <section>
            <h3 className="mb-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Presets</h3>
            <div role="radiogroup" aria-label="Theme preset" className="grid grid-cols-2 gap-2">
                {THEME_PRESETS.map((p) => (
                    <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={active === p.id}
                        title={p.description}
                        onClick={() => onPick(p)}
                        className={cn(
                            'rounded-md border p-2 text-left transition-colors',
                            active === p.id ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/40',
                        )}
                    >
                        <span className="mb-2 flex h-6 overflow-hidden rounded" aria-hidden>
                            <span className="flex-1" style={{ backgroundColor: p.swatch.background }} />
                            <span className="flex-1" style={{ backgroundColor: p.swatch.primary }} />
                            <span className="w-4" style={{ backgroundColor: p.swatch.accent }} />
                        </span>
                        <span className="block truncate text-[0.8125rem] font-medium" style={{ fontFamily: `'${p.values.heading_font}', serif` }}>{p.name}</span>
                    </button>
                ))}
            </div>
            <p className="mt-2 text-[0.8125rem] text-muted-foreground">
                {active ? 'Change any value below to make it your own.' : 'Custom theme. Pick a preset to start over.'}
            </p>
        </section>
    )
}

/**
 * The storefront decodes the preview payload with Buffer.from(x, 'base64url'), so
 * this must produce base64URL. It must also survive non-Latin1 copy: bare btoa()
 * throws on a single accented character, so UTF-8 encode first.
 */
function toBase64Url(input: string): string {
    const bytes = new TextEncoder().encode(input)
    let binary = ''
    for (const b of bytes) binary += String.fromCharCode(b)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * store_themes column -> the --sf-* var the storefront reads. The regex alone is
 * wrong for four of them (the storefront reads --sf-font-heading, not
 * --sf-heading-font), so those are listed.
 */
const CSS_VAR_NAMES: Record<string, string> = {
    heading_font: 'font-heading',
    body_font: 'font-body',
    font_scale: 'font-scale',
    border_radius: 'border-radius',
}

function cssVarName(columnId: string): string {
    return CSS_VAR_NAMES[columnId] ?? columnId.replace(/_color$/, '').replace(/^dark_/, 'dark-').replace(/_/g, '-')
}
