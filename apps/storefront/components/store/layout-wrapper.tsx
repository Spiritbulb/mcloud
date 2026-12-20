'use client'


import { useEffect, useState } from 'react'
import { notFound, usePathname } from 'next/navigation'
import StoreNav from './store-nav'
import StoreFooter from './store-footer'
import CartIsland from './CartIsland'
import WishlistIsland from './WishlistIsland'
import { headerFooterSchemes, resolveThemeId, type StoreThemeId } from '@/lib/store-themes'
import { colorsFrom, layoutThemeFrom } from '@/lib/layout-message'
import { resolveScheme, schemeAttrs, schemeCss, toneOf, type ColorSystem } from '@/lib/color-logic'
import ComingSoon from './coming-soon'
import { showsComingSoon } from './store-gate-logic'

function LiquidScriptRunner() {
    const pathname = usePathname()

    useEffect(() => {
        const container = document.querySelector('[data-liquid]')
        if (!container) return
        container.querySelectorAll('script').forEach((oldScript) => {
            const newScript = document.createElement('script')
            newScript.textContent = oldScript.textContent
            oldScript.parentNode?.replaceChild(newScript, oldScript)
        })
    }, [pathname])

    return null
}

export default function LayoutWrapper({
    children,
    store,
    cssVars,
    colors,
    settings,
    pages = [],
}: {
    children: React.ReactNode
    store: any
    cssVars: React.CSSProperties
    colors: ColorSystem
    settings: any
    pages?: { slug: string; title: string }[]
}) {
    const pathname = usePathname()
    // The Editor's preview can show an unsaved theme; a real visitor never gets a message.
    const [previewTheme, setPreviewTheme] = useState<StoreThemeId | null>(null)
    // ...and unsaved colours, which re-colour the page live without a reload.
    const [previewColors, setPreviewColors] = useState<ColorSystem | null>(null)
    useEffect(() => {
        if (window.parent === window) return
        const own = window.location.origin
        const onMessage = (e: MessageEvent) => {
            const id = layoutThemeFrom(e, own, true)
            if (id) setPreviewTheme(id)
            const system = colorsFrom(e, own, true)
            if (system) setPreviewColors(system)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [])

    // Sections are server HTML, not React: their tone (light/dark) is set here when colours change.
    useEffect(() => {
        if (!previewColors) return
        document.querySelectorAll<HTMLElement>('[data-liquid] [data-sf-scheme]').forEach((el) => {
            const bg = resolveScheme(previewColors, el.getAttribute('data-sf-scheme')).colors.background
            el.setAttribute('data-sf-tone', toneOf(bg))
        })
    }, [previewColors])

    if (pathname.includes('/settings')) {
        return <>{children}</>
    }

    const theme = previewTheme ?? resolveThemeId(settings)
    const active = previewColors ?? colors
    const { header, footer } = headerFooterSchemes(active, theme)

    return (
        <div
            className="storefront-root"
            data-sf-css
            data-sf-theme={theme}
            {...schemeAttrs(active, active.page)}
            style={cssVars}
        >
            {/* After the layout's own #sf-schemes, so the same rules with unsaved colours win. */}
            {previewColors && <style id="sf-schemes-preview">{schemeCss(previewColors)}</style>}
            {showsComingSoon(store?.is_active, pathname) ? (
                // Switched off: only the coming soon page, no menu, cart or footer. The page itself
                // has already answered "not found" (so search engines drop it), never its content.
                <ComingSoon store={store} />
            ) : (
                <>
                    <StoreNav store={store} pages={pages} theme={theme} scheme={schemeAttrs(active, header)} />
                    <div className="sf-page">{children}</div>
                    <StoreFooter store={store} settings={settings} themeId={theme} scheme={schemeAttrs(active, footer)} />
                    <CartIsland />
                    <WishlistIsland />
                    <LiquidScriptRunner />
                </>
            )}
        </div>
    )
}