'use client'


import { useEffect, useState } from 'react'
import { notFound, usePathname } from 'next/navigation'
import StoreNav from './store-nav'
import StoreFooter from './store-footer'
import CartIsland from './CartIsland'
import WishlistIsland from './WishlistIsland'
import { headerFooterSchemes, resolveThemeId, type StoreThemeId } from '@/lib/store-themes'
import { layoutThemeFrom } from '@/lib/layout-message'
import { schemeAttrs, type ColorSystem } from '@/lib/color-logic'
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
    useEffect(() => {
        if (window.parent === window) return
        const own = window.location.origin
        const onMessage = (e: MessageEvent) => {
            const id = layoutThemeFrom(e, own, true)
            if (id) setPreviewTheme(id)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [])

    if (pathname.includes('/settings')) {
        return <>{children}</>
    }

    const theme = previewTheme ?? resolveThemeId(settings)
    const { header, footer } = headerFooterSchemes(colors, theme)

    return (
        <div
            className="storefront-root"
            data-sf-css
            data-sf-theme={theme}
            {...schemeAttrs(colors, colors.page)}
            style={cssVars}
        >
            {showsComingSoon(store?.is_active, pathname) ? (
                // Switched off: only the coming soon page, no menu, cart or footer. The page itself
                // has already answered "not found" (so search engines drop it), never its content.
                <ComingSoon store={store} />
            ) : (
                <>
                    <StoreNav store={store} pages={pages} theme={theme} scheme={schemeAttrs(colors, header)} />
                    {children}
                    <StoreFooter store={store} settings={settings} themeId={theme} scheme={schemeAttrs(colors, footer)} />
                    <CartIsland />
                    <WishlistIsland />
                    <LiquidScriptRunner />
                </>
            )}
        </div>
    )
}