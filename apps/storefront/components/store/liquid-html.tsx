'use client'

import { useEffect, useRef } from 'react'

/**
 * A page's Liquid HTML, and the fade-in of its cards (.sf-animate-fadein) as they scroll
 * into view. The reveal lives here, not in a template's <script>: it then covers every card
 * on every page, whichever sections the page has, and is re-armed whenever the HTML changes.
 *
 * Cards are hidden only after `data-sf-reveal` is set (storefront.css), so without
 * JavaScript, or if anything here fails, the products simply show. Cards already on screen
 * are shown at once, so arming never blinks what the visitor is looking at.
 */
export default function LiquidHtml({ html }: { html: string }) {
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const root = ref.current
        if (!root) return
        const cards = [...root.querySelectorAll<HTMLElement>('.sf-animate-fadein:not(.sf-visible)')]
        if (!cards.length) return
        if (typeof IntersectionObserver === 'undefined') {
            cards.forEach((c) => c.classList.add('sf-visible'))
            return
        }
        const onScreen = (el: HTMLElement) => {
            const r = el.getBoundingClientRect()
            return r.bottom > 0 && r.top < window.innerHeight && r.width > 0
        }
        const io = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting) continue
                e.target.classList.add('sf-visible')
                io.unobserve(e.target)
            }
        }, { threshold: 0.08 })
        for (const c of cards) {
            if (onScreen(c)) c.classList.add('sf-visible')
            else io.observe(c)
        }
        root.setAttribute('data-sf-reveal', '')
        return () => io.disconnect()
    }, [html])

    return <div ref={ref} data-liquid suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />
}
