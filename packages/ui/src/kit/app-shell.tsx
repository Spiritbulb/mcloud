'use client'

import { useRef, useState, type ReactNode, type TouchEvent } from 'react'
import Link from 'next/link'
import { cn } from '../utils'
import { ThemedLogo } from '../themed-logo'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '../dropdown-menu'
import { Avatar } from './avatar'
import { Icon } from './icon'
import type { ShellNavItem, ShellNavSection } from './nav-logic'

// The one app frame for the admin, the org hub and store settings: a flush sidebar (collapsible
// to a rail on desktop, a swipeable drawer on phones), a 48px header with breadcrumbs, and the
// page. What differs between the three is data: the nav model, the context block under the logo
// (org or store), the header actions and the account menu.
//
// The store dashboard (Reach) opts into the app's shape instead: `tabs` puts a bottom tab bar on phones in place
// of the drawer, `footer` replaces the account menu, `back` puts a back link above the page, and without crumbs or
// actions there is no header bar (docs/superpowers/specs/2026-12-08-reach-shell-design.md).

export type ShellUser = { name: string; email: string; avatarUrl?: string | null }
export type ShellCrumb = { label: string; href?: string }
export type ShellMenuLink = { label: string; href: string; icon: string; external?: boolean }

const ICON_BUTTON =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'

/** Absolute URLs (the other app, docs) are plain anchors; app paths use client navigation. */
function AnyLink({ href, external, className, children, onClick, title, current }: {
    href: string
    external?: boolean
    className?: string
    children: ReactNode
    onClick?: () => void
    title?: string
    /** The page this link points at is the one on screen (`aria-current`, on the link itself so it is announced). */
    current?: boolean
}) {
    const ariaCurrent = current ? ('page' as const) : undefined
    if (external || /^https?:\/\//.test(href)) {
        return (
            <a href={href} className={className} onClick={onClick} title={title} aria-current={ariaCurrent} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                {children}
            </a>
        )
    }
    return <Link href={href} className={className} onClick={onClick} title={title} aria-current={ariaCurrent}>{children}</Link>
}

// ─── Sidebar pieces ───────────────────────────────────────────────────────────

function NavLink({ item, active, rail, large, onNavigate }: { item: ShellNavItem; active: boolean; rail: boolean; large?: boolean; onNavigate?: () => void }) {
    return (
        <li className="list-none">
            <AnyLink
                href={item.href}
                external={item.external}
                title={rail ? item.label : undefined}
                onClick={onNavigate}
                current={active}
                className={cn(
                    'relative flex w-full items-center gap-2.5 rounded-md transition-colors duration-100',
                    rail ? 'mx-auto h-9 w-9 justify-center' : large ? 'h-10 px-3' : 'h-8 px-2.5',
                    active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
            >
                {item.image ? (
                    // A partner's mark, at the glyph's size. Plain <img>: the kit does not depend on next/image.
                    // With `imageDark`, the app's `.dark` class picks one (an SVG's own media query follows
                    // the device, not the app's theme switch).
                    <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.image} alt="" width={rail || large ? 20 : 18} height={rail || large ? 20 : 18} className={cn('shrink-0 rounded-[0.25rem]', item.imageDark && 'dark:hidden')} />
                        {item.imageDark && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.imageDark} alt="" width={rail || large ? 20 : 18} height={rail || large ? 20 : 18} className="hidden shrink-0 rounded-[0.25rem] dark:block" />
                        )}
                    </>
                ) : (
                    <Icon name={item.icon} size={rail || large ? 20 : 18} className={active ? 'text-foreground' : undefined} />
                )}
                {rail && !!item.count && <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-primary" />}
                {rail && <CountText item={item} />}
                {!rail && (
                    <>
                        <span className={cn('flex-1 truncate text-left', large ? 'text-[1rem]' : 'text-[0.875rem]')}>{item.label}</span>
                        {item.badge && (
                            <span className="rounded bg-muted px-1 py-px text-[0.6875rem] font-medium leading-3 text-muted-foreground">{item.badge}</span>
                        )}
                        {!!item.count && <CountBadge count={item.count} />}
                        <CountText item={item} />
                        {item.external && <Icon name="open_in_new" size={13} className="text-muted-foreground/70" />}
                    </>
                )}
            </AnyLink>
        </li>
    )
}

/** What a count badge says, for screen readers ("Orders, 3 to deliver"); the badge itself is hidden from them. */
function CountText({ item }: { item: ShellNavItem }) {
    if (!item.count) return null
    return <span className="sr-only">, {item.count} {item.countLabel ?? ''}</span>
}

function CountBadge({ count, className }: { count: number; className?: string }) {
    return (
        <span aria-hidden className={cn('flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[0.75rem] font-semibold leading-none text-primary-foreground tabular-nums', className)}>
            {count > 99 ? '99+' : count}
        </span>
    )
}

/** A sidebar link in the nav's style, for a `footer` (e.g. Upgrade). */
export function ShellLink({ item, active = false, rail, large }: { item: ShellNavItem; active?: boolean; rail: boolean; large?: boolean }) {
    return <ul className="list-none p-0"><NavLink item={item} active={active} rail={rail} large={large} /></ul>
}

/** The person, as a link to their account page: the `footer` counterpart of the account menu. */
export function ShellAccountLink({ user, href, active = false, rail, large }: { user: ShellUser; href: string; active?: boolean; rail: boolean; large?: boolean }) {
    return (
        <AnyLink
            href={href}
            title={rail ? user.name : undefined}
            current={active}
            className={cn(
                'flex w-full items-center gap-2.5 rounded-md transition-colors duration-100',
                rail ? 'mx-auto h-9 w-9 justify-center' : 'px-2 py-1.5',
                active ? 'bg-muted' : 'hover:bg-muted/60',
            )}
        >
            <Avatar name={user.name} src={user.avatarUrl} shape="circle" />
            {!rail && (
                <span className="flex min-w-0 flex-1 flex-col text-left">
                    <span className={cn('truncate font-medium leading-tight text-foreground', large ? 'text-[0.9375rem]' : 'text-[0.8125rem]')}>{user.name}</span>
                    <span className={cn('truncate leading-tight text-muted-foreground', large ? 'text-[0.8125rem]' : 'text-[0.75rem]')}>Account</span>
                </span>
            )}
        </AnyLink>
    )
}

const TAB_BAR_SPACE = ':root{--shell-bottom:calc(3.5rem + env(safe-area-inset-bottom))}@media (min-width:768px){:root{--shell-bottom:0px}}'

/** Phone tab bar, like the Reach app's: icon over label, the active one in the primary colour. */
function BottomTabs({ tabs, activeId }: { tabs: ShellNavItem[]; activeId: string | undefined }) {
    return (
        <nav aria-label="Main" className="shrink-0 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
            {/* How much of the screen's foot the bar takes, so toasts and SaveStatus sit above it (0 elsewhere). */}
            <style>{TAB_BAR_SPACE}</style>
            <ul className="grid list-none p-0" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
                {tabs.map((t) => {
                    const active = t.id === activeId
                    return (
                        <li key={t.id}>
                            <AnyLink
                                href={t.href}
                                external={t.external}
                                current={active}
                                className={cn('flex h-14 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium', active ? 'text-primary' : 'text-muted-foreground')}
                            >
                                <span className="relative">
                                    <Icon name={t.icon} size={24} filled={active} />
                                    {!!t.count && <CountBadge count={t.count} className="absolute -right-3 -top-1 h-4 min-w-4 px-1 text-[0.625rem]" />}
                                </span>
                                <span>{t.label}</span>
                                <CountText item={t} />
                            </AnyLink>
                        </li>
                    )
                })}
            </ul>
        </nav>
    )
}

function ThemeToggle({ rail, onToggle }: { rail: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            onClick={onToggle}
            title="Toggle theme"
            className={cn(
                'flex w-full items-center gap-2.5 rounded-md text-muted-foreground transition-colors duration-100 hover:bg-muted/60 hover:text-foreground',
                rail ? 'mx-auto h-9 w-9 justify-center' : 'h-8 px-2.5',
            )}
        >
            {/* Both are rendered; the .dark class decides which shows, so server and client agree.
                Wrappers do the hiding: the icon font's own CSS would override `hidden` on the glyph. */}
            <span className="inline-flex dark:hidden"><Icon name="dark_mode" size={rail ? 20 : 18} /></span>
            <span className="hidden dark:inline-flex"><Icon name="light_mode" size={rail ? 20 : 18} /></span>
            {!rail && (
                <span className="text-[0.875rem]">
                    <span className="dark:hidden">Dark mode</span>
                    <span className="hidden dark:inline">Light mode</span>
                </span>
            )}
        </button>
    )
}

function AccountMenu({ user, links, signOutHref, rail, large }: { user: ShellUser; links: ShellMenuLink[]; signOutHref: string; rail: boolean; large?: boolean }) {
    return (
        <div className="border-t border-border px-2 py-2">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        title={rail ? user.name : undefined}
                        className={cn(
                            'flex w-full items-center gap-2.5 rounded-md outline-none transition-colors duration-100 hover:bg-muted',
                            rail ? 'mx-auto h-9 w-9 justify-center' : 'px-2 py-1.5',
                        )}
                    >
                        <Avatar name={user.name} src={user.avatarUrl} shape="circle" />
                        {!rail && (
                            <>
                                <span className="flex min-w-0 flex-1 flex-col text-left">
                                    <span className={cn('truncate font-medium leading-tight text-foreground', large ? 'text-[0.9375rem]' : 'text-[0.8125rem]')}>{user.name}</span>
                                    <span className={cn('truncate leading-tight text-muted-foreground', large ? 'text-[0.8125rem]' : 'text-[0.75rem]')}>{user.email}</span>
                                </span>
                                <Icon name="unfold_more" size={16} className="text-muted-foreground" />
                            </>
                        )}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side={rail ? 'right' : 'top'} align="start" className="w-56 rounded-lg border border-border bg-popover p-1 shadow-lg">
                    <div className="mb-1 flex items-center gap-2 px-2 py-1.5">
                        <Avatar name={user.name} src={user.avatarUrl} shape="circle" />
                        <span className="flex min-w-0 flex-col">
                            <span className="truncate text-[0.8125rem] font-medium text-foreground">{user.name}</span>
                            <span className="truncate text-[0.75rem] text-muted-foreground">{user.email}</span>
                        </span>
                    </div>
                    {links.length > 0 && <DropdownMenuSeparator />}
                    {links.map((l) => (
                        <DropdownMenuItem key={l.label} asChild className="cursor-pointer gap-2 rounded-md text-[0.875rem]">
                            <AnyLink href={l.href} external={l.external}>
                                <Icon name={l.icon} size={16} className="text-muted-foreground" />
                                {l.label}
                            </AnyLink>
                        </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="cursor-pointer gap-2 rounded-md text-[0.875rem] text-destructive focus:text-destructive">
                        {/* A real link: sign-out is a route, and needs no client-side navigation. */}
                        <a href={signOutHref}>
                            <Icon name="logout" size={16} />
                            Sign out
                        </a>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}

type SidebarProps = {
    sections: ShellNavSection[]
    activeId: string | undefined
    brandHref: string
    brandTag?: string
    logo?: ReactNode
    context?: ReactNode
    user?: ShellUser
    menuLinks: ShellMenuLink[]
    signOutHref?: string
    onToggleTheme?: () => void
    /** The store dashboard's larger type and spacing (AppShell size="large"). */
    large?: boolean
    footer?: (rail: boolean) => ReactNode
}

function Sidebar({
    rail,
    onToggleRail,
    onClose,
    ...p
}: SidebarProps & { rail: boolean; onToggleRail?: () => void; onClose?: () => void }) {
    return (
        // In the phone drawer (onClose) the sidebar fills the panel; a fixed width there left a strip
        // of empty sheet beyond the nav's border.
        <aside
            className={cn(
                'flex h-full flex-col bg-background',
                onClose ? 'w-full' : cn('border-r border-border transition-[width] duration-200 ease-out', rail ? 'w-[3.5rem]' : p.large ? 'w-[17rem]' : 'w-[14.5rem]'),
            )}
        >
            <div className={cn('flex shrink-0 items-center border-b border-border', p.large ? 'h-14' : 'h-12', rail ? 'justify-center px-2' : 'justify-between px-4')}>
                {!rail && (
                    <AnyLink href={p.brandHref} className="flex shrink-0 items-center gap-2">
                        {p.logo ?? <ThemedLogo className="h-5 w-auto" />}
                        {p.brandTag && (
                            <span className="rounded bg-muted px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">{p.brandTag}</span>
                        )}
                    </AnyLink>
                )}
                {onClose ? (
                    <button type="button" onClick={onClose} aria-label="Close navigation" className={ICON_BUTTON}>
                        <Icon name="close" size={18} />
                    </button>
                ) : onToggleRail ? (
                    <button
                        type="button"
                        onClick={onToggleRail}
                        title={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                        aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                        className={ICON_BUTTON}
                    >
                        <Icon name={rail ? 'left_panel_open' : 'left_panel_close'} size={18} />
                    </button>
                ) : null}
            </div>

            {p.context && !rail && <div className="shrink-0 border-b border-border p-2">{p.context}</div>}

            <nav aria-label="Main" className="relative flex-1 overflow-y-auto overflow-x-hidden pb-2">
                {p.sections.map((section, i) => (
                    <div key={section.id}>
                        {rail ? (
                            i > 0 && <div className="mx-2 my-2 h-px bg-border" />
                        ) : section.label ? (
                            <div className={p.large ? 'px-4 pb-1.5 pt-4' : 'px-3.5 pb-1 pt-3'}><span className={cn('font-medium text-muted-foreground', p.large ? 'text-[0.8125rem]' : 'text-[0.75rem]')}>{section.label}</span></div>
                        ) : (
                            <div className="pt-2" />
                        )}
                        <ul className={cn('list-none space-y-0.5 p-0', !rail && 'px-2', rail && i === 0 && 'pt-2')}>
                            {section.items.map((item) => (
                                <NavLink key={item.id} item={item} active={p.activeId === item.id} rail={rail} large={p.large} onNavigate={onClose} />
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>

            {p.onToggleTheme && (
                <div className={cn('pb-1', !rail && 'px-2')}>
                    <ThemeToggle rail={rail} onToggle={p.onToggleTheme} />
                </div>
            )}
            {p.footer
                ? <div className={cn('space-y-0.5 border-t border-border py-2', !rail && 'px-2')}>{p.footer(rail)}</div>
                : p.user && p.signOutHref && <AccountMenu user={p.user} links={p.menuLinks} signOutHref={p.signOutHref} rail={rail} large={p.large} />}
        </aside>
    )
}

/** Phone drawer: slides in from the left; swipe left on it to close, or pull the edge tab to open. */
function MobileDrawer({ open, onOpen, onClose, children }: { open: boolean; onOpen: () => void; onClose: () => void; children: ReactNode }) {
    const start = useRef<{ x: number; y: number } | null>(null)
    const dragging = useRef(false)
    const [dragX, setDragX] = useState(0)
    const tabStart = useRef<number | null>(null)
    const [tabDragX, setTabDragX] = useState(0)

    const panelTouchStart = (e: TouchEvent) => {
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        dragging.current = false
        setDragX(0)
    }
    const panelTouchMove = (e: TouchEvent) => {
        if (!start.current) return
        const dx = e.touches[0].clientX - start.current.x
        const dy = Math.abs(e.touches[0].clientY - start.current.y)
        if (!dragging.current && dy > 10) { start.current = null; return }
        if (dx < 0) { dragging.current = true; setDragX(dx) }
    }
    const panelTouchEnd = () => {
        if (dragX < -60) onClose()
        setDragX(0)
        dragging.current = false
        start.current = null
    }

    const transform = open
        ? dragX < 0 ? `translateX(${dragX}px)` : undefined
        : tabDragX > 0 ? `translateX(calc(-100% + ${tabDragX}px))` : undefined

    return (
        <>
            {open && <div className="fixed inset-0 z-40 bg-black/20 md:hidden" onClick={onClose} aria-hidden />}
            {!open && (
                <div
                    className="fixed left-0 top-1/2 z-50 md:hidden"
                    style={{ transform: `translateY(-50%) translateX(${Math.min(tabDragX, 240)}px)` }}
                    onTouchStart={(e) => { tabStart.current = e.touches[0].clientX; setTabDragX(0) }}
                    onTouchMove={(e) => {
                        if (tabStart.current === null) return
                        const dx = e.touches[0].clientX - tabStart.current
                        if (dx >= 0) setTabDragX(Math.min(dx, 240))
                    }}
                    onTouchEnd={() => { if (tabDragX >= 60) onOpen(); setTabDragX(0); tabStart.current = null }}
                >
                    <button type="button" onClick={onOpen} aria-label="Open navigation" className="flex h-14 w-5 items-center justify-center rounded-r-md border border-l-0 border-border bg-card shadow-sm">
                        <Icon name="chevron_right" size={14} className="text-muted-foreground" />
                    </button>
                </div>
            )}
            <div
                className={cn(
                    'fixed inset-y-0 left-0 z-50 flex h-dvh w-[17.5rem] max-w-[85vw] flex-col border-r border-border bg-background shadow-xl md:hidden',
                    // No transition while a finger is moving the panel, so it tracks the touch.
                    dragX === 0 && tabDragX === 0 && 'transition-transform duration-200 ease-out',
                    open ? 'translate-x-0' : '-translate-x-full',
                )}
                style={transform ? { transform } : undefined}
                onTouchStart={panelTouchStart}
                onTouchMove={panelTouchMove}
                onTouchEnd={panelTouchEnd}
            >
                {children}
            </div>
        </>
    )
}

// ─── AppShell ─────────────────────────────────────────────────────────────────

export function AppShell({
    sections,
    activeId,
    brandHref,
    brandTag,
    logo,
    context,
    user,
    menuLinks = [],
    signOutHref,
    crumbs,
    actions,
    banner,
    content = 'page',
    size = 'default',
    onToggleTheme,
    tabs,
    back,
    footer,
    children,
}: {
    sections: ShellNavSection[]
    activeId: string | undefined
    /** Where the logo goes. */
    brandHref: string
    /** Quiet tag beside the logo, e.g. "Admin". */
    brandTag?: string
    /** The product mark top-left. Defaults to the MCloud logo; the store dashboard passes Reach's. */
    logo?: ReactNode
    /** Under the logo: the org or store this nav belongs to (see ContextSwitcher). Hidden in rail mode. */
    context?: ReactNode
    /** The account menu at the sidebar's foot (with menuLinks and signOutHref), unless `footer` replaces it. */
    user?: ShellUser
    /** Account menu entries above "Sign out". */
    menuLinks?: ShellMenuLink[]
    signOutHref?: string
    /** Without crumbs or actions, no header bar is drawn. */
    crumbs?: ShellCrumb[]
    /** Header, right-hand side (wallet balance, help, overflow menu). */
    actions?: ReactNode
    /** Full-width strip above the header (announcements). */
    banner?: ReactNode
    /**
     * `page` (default): the shell scrolls the page and gives it the standard width and padding.
     * `bare`: the page manages its own scrolling and edges (editors, previews, legacy screens).
     */
    content?: 'page' | 'bare'
    /**
     * `large`: bigger type and roomier nav, and the page sits beside the sidebar instead of centred
     * in the space left over. The store dashboard (Reach) uses it; apps/web keeps the default.
     */
    size?: 'default' | 'large'
    /** Theme switch. Passed in so the kit does not pick a theme library; omit to hide the toggle. */
    onToggleTheme?: () => void
    /** A bottom tab bar on phones, in place of the drawer (the Reach app's shape). */
    tabs?: ShellNavItem[]
    /** A back link above the page (content="page"), in place of breadcrumbs. */
    back?: { label: string; href: string } | null
    /** Replaces the account menu at the sidebar's foot; told whether the sidebar is a rail. */
    footer?: (rail: boolean) => ReactNode
    children: ReactNode
}) {
    const [rail, setRail] = useState(false)
    const [drawer, setDrawer] = useState(false)
    const large = size === 'large'
    const sidebar: SidebarProps = { sections, activeId, brandHref, brandTag, logo, context, user, menuLinks, signOutHref, onToggleTheme, large, footer }
    const header = !!(crumbs?.length || actions) || !tabs

    return (
        <div className="flex h-[100dvh] overflow-hidden bg-background">
            <div className="hidden h-full shrink-0 md:flex">
                <Sidebar {...sidebar} rail={rail} onToggleRail={() => setRail((r) => !r)} />
            </div>
            {!tabs && (
                <MobileDrawer open={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)}>
                    <Sidebar {...sidebar} rail={false} onClose={() => setDrawer(false)} />
                </MobileDrawer>
            )}

            {/* No header: the page starts under the phone's status bar (viewport-fit=cover). */}
            <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', !header && 'pt-[env(safe-area-inset-top)]')}>
                {banner}
                {header && <header className={cn('z-30 flex shrink-0 items-center gap-3 border-b border-border bg-background px-4 md:px-6', large ? 'h-14' : 'h-12')}>
                    {!tabs && (
                        <button type="button" onClick={() => setDrawer(true)} aria-label="Open navigation" className={cn(ICON_BUTTON, 'h-8 w-8 md:hidden')}>
                            <Icon name="menu" size={20} />
                        </button>
                    )}
                    <nav aria-label="Breadcrumb" className={cn('flex min-w-0 flex-1 items-center gap-1.5', large ? 'text-[0.9375rem]' : 'text-[0.875rem]')}>
                        {(crumbs ?? []).map((c, i, all) => {
                            const last = i === all.length - 1
                            return (
                                <span key={`${c.label}-${i}`} className={cn('flex min-w-0 items-center gap-1.5', !last && 'max-sm:hidden')}>
                                    {i > 0 && <Icon name="chevron_right" size={14} className="text-muted-foreground/50" />}
                                    {c.href && !last ? (
                                        <AnyLink href={c.href} className="truncate text-muted-foreground transition-colors hover:text-foreground">{c.label}</AnyLink>
                                    ) : (
                                        <span aria-current={last ? 'page' : undefined} className={last ? 'truncate font-medium text-foreground' : 'truncate text-muted-foreground'}>
                                            {c.label}
                                        </span>
                                    )}
                                </span>
                            )
                        })}
                    </nav>
                    {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
                </header>}

                {/* relative: anything absolutely positioned inside (sr-only labels) is clipped by this
                    scroller; without it, it anchored to the page and stretched the page past the shell. */}
                {content === 'page' ? (
                    <main className="relative min-h-0 flex-1 overflow-y-auto">
                        <div className={cn('w-full max-w-page px-4 py-6', large ? 'md:px-10 md:py-10' : 'mx-auto md:px-8 md:py-8')}>
                            {back && (
                                <AnyLink href={back.href} className="-ml-1 mb-3 inline-flex items-center gap-0.5 rounded-md text-[0.9375rem] font-semibold text-primary hover:underline">
                                    <Icon name="chevron_left" size={20} />
                                    {back.label}
                                </AnyLink>
                            )}
                            {children}
                        </div>
                    </main>
                ) : (
                    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>
                )}
                {tabs && <BottomTabs tabs={tabs} activeId={activeId} />}
            </div>
        </div>
    )
}

// ─── ContextSwitcher ──────────────────────────────────────────────────────────

export type ContextOption = { key: string; name: string; detail?: string; logo?: string | null; href: string }

/**
 * The org or store this nav belongs to, shown under the logo. With `options`, it opens a menu to
 * switch to another one; `links` add actions at the bottom of that menu (e.g. "All stores").
 */
export function ContextSwitcher({
    name,
    detail,
    logo,
    options = [],
    links = [],
    menuLabel,
}: {
    name: string
    detail?: string
    logo?: string | null
    options?: ContextOption[]
    links?: ShellMenuLink[]
    /** Heading above the options, e.g. "Switch store". */
    menuLabel?: string
}) {
    const card = (
        <>
            <Avatar name={name} src={logo} />
            <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate text-[0.875rem] font-medium leading-tight text-foreground">{name}</span>
                {detail && <span className="truncate text-[0.75rem] leading-tight text-muted-foreground">{detail}</span>}
            </span>
        </>
    )
    if (options.length === 0 && links.length === 0) {
        return <div className="flex items-center gap-2.5 px-2 py-1.5">{card}</div>
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button type="button" className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 outline-none transition-colors hover:bg-muted">
                    {card}
                    <Icon name="unfold_more" size={16} className="text-muted-foreground" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[13.5rem] rounded-lg border border-border bg-popover p-1 shadow-lg">
                {menuLabel && <p className="px-2 pb-1 pt-1.5 text-[0.75rem] font-medium text-muted-foreground">{menuLabel}</p>}
                {options.map((o) => (
                    <DropdownMenuItem key={o.key} asChild className="cursor-pointer gap-2 rounded-md text-[0.875rem]">
                        {/* A full navigation: switching org or store reloads its whole context. */}
                        <a href={o.href}>
                            <Avatar name={o.name} src={o.logo} />
                            <span className="flex min-w-0 flex-col">
                                <span className={cn('truncate', o.name === name && 'font-medium')}>{o.name}</span>
                                {o.detail && <span className="truncate text-[0.75rem] text-muted-foreground">{o.detail}</span>}
                            </span>
                            {o.name === name && <Icon name="check" size={15} className="ml-auto text-muted-foreground" />}
                        </a>
                    </DropdownMenuItem>
                ))}
                {links.length > 0 && options.length > 0 && <DropdownMenuSeparator />}
                {links.map((l) => (
                    <DropdownMenuItem key={l.label} asChild className="cursor-pointer gap-2 rounded-md text-[0.875rem]">
                        <AnyLink href={l.href} external={l.external}>
                            <Icon name={l.icon} size={16} className="text-muted-foreground" />
                            {l.label}
                        </AnyLink>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
