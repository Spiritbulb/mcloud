// What the new content sections hand their templates, worked out here rather than in Liquid:
// links built from phone numbers, the map's URLs, and item lists cleaned and capped. Pure.
import { safeUrl } from '@mcloud/liquid/safe-url'

/** A Kenyan or international WhatsApp number as wa.me wants it (digits, country code first), or null. */
export function whatsappDigits(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const wa = /wa\.me\/(\d+)/.exec(raw)
    let d = (wa ? wa[1] : raw).replace(/[\s().+-]/g, '')
    if (!/^\d+$/.test(d)) return null
    if (/^0[17]\d{8}$/.test(d)) d = `254${d.slice(1)}`
    else if (/^[17]\d{8}$/.test(d)) d = `254${d}`
    return d.length >= 9 && d.length <= 15 ? d : null
}

type Store = { settings?: unknown } | null | undefined

function storeWhatsapp(store: Store): string | null {
    const s = store?.settings
    if (!s || typeof s !== 'object') return null
    const links = (s as { socialLinks?: unknown }).socialLinks
    return links && typeof links === 'object' ? whatsappDigits((links as { whatsapp?: unknown }).whatsapp) : null
}

/**
 * The contact section's button link. WhatsApp (the default) uses the section's number, else the
 * store's WhatsApp from Socials; Call makes a tel: link; Link is the merchant's URL, checked.
 * '' means no button.
 */
export function contactHref(section: Record<string, unknown>, store: Store): string {
    const action = section.action
    if (action === 'link') return safeUrl(section.buttonUrl)
    if (action === 'call') {
        const d = whatsappDigits(section.phone)
        return d ? `tel:+${d}` : ''
    }
    const d = whatsappDigits(section.phone) ?? storeWhatsapp(store)
    return d ? `https://wa.me/${d}` : ''
}

/** A keyless Google Maps embed of the address text, and a link that opens it. null without an address. */
export function mapUrls(address: unknown): { embed: string; link: string } | null {
    if (typeof address !== 'string' || !address.trim()) return null
    const q = encodeURIComponent(address.trim().slice(0, 300))
    return {
        embed: `https://www.google.com/maps?q=${q}&output=embed`,
        link: `https://www.google.com/maps/search/?api=1&query=${q}`,
    }
}

const clamp = (n: unknown, lo: number, hi: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : undefined

/** A section's items as its template may use them: objects only, at most `max`, links checked, numbers clamped. */
export function cleanItems(raw: unknown, max: number): Record<string, unknown>[] {
    if (!Array.isArray(raw)) return []
    const out: Record<string, unknown>[] = []
    for (const v of raw) {
        if (out.length >= max) break
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue
        const item = { ...(v as Record<string, unknown>) }
        if ('buttonUrl' in item) item.buttonUrl = safeUrl(item.buttonUrl)
        for (const [k, lo, hi] of [['x', 0, 100], ['y', 0, 100], ['stars', 1, 5]] as const) {
            if (k in item) item[k] = clamp(item[k], lo, hi)
        }
        // Templates loop `(1..stars)`: a fraction there would fail the whole page.
        if (typeof item.stars === 'number') item.stars = Math.round(item.stars)
        out.push(item)
    }
    return out
}

/** The clip and poster the Editor previews the video hero with until a Pro store uploads its own. */
export const SAMPLE_VIDEO = '/sample/hero-sample.mp4'
export const SAMPLE_POSTER = '/sample/hero-sample.jpg'

/** The hero layouts written once for every theme (classic/snippets/hero-layouts.liquid). */
const SHARED_HERO = new Set(['spotlight', 'editorial', 'collage', 'strip', 'video'])

type Slide = { image?: unknown }

/**
 * What the hero needs for the shared layouts. `extra_layout` names one only when it has what it
 * needs; otherwise it is '' and the theme draws its own layout (each hero.liquid maps the new
 * names onto full or minimal).
 */
export function heroExtras(input: {
    settings: Record<string, unknown> | undefined
    products: unknown[]
    store: Store
    slides: Slide[]
    plan: 'free' | 'hobby' | 'pro'
    /** The Editor preview. */
    preview: boolean
}): Record<string, unknown> {
    const s = input.settings ?? {}
    const layout = typeof s.layout === 'string' && SHARED_HERO.has(s.layout) ? s.layout : ''
    const out: Record<string, unknown> = { extra_layout: '' }
    const firstImage = input.slides.map((x) => x.image).find((i): i is string => typeof i === 'string' && i !== '')
    switch (layout) {
        case 'spotlight': {
            const id = Array.isArray(s.spotlight) ? s.spotlight[0] : undefined
            const product = input.products.find((p) => (p as { id?: unknown })?.id === id)
            if (!product) return out
            const wa = storeWhatsapp(input.store)
            const name = String((product as { name?: unknown }).name ?? '')
            const whatsapp_order = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(`Hi, I would like to order ${name}`)}` : ''
            return { extra_layout: 'spotlight', spotlight: product, whatsapp_order }
        }
        case 'collage':
            return firstImage ? { extra_layout: 'collage' } : out
        case 'strip': {
            const strip = cleanItems(s.strip, 50).filter((m) => typeof m.title === 'string' && m.title.trim() !== '').slice(0, 8)
            return strip.length ? { extra_layout: 'strip', strip } : out
        }
        case 'video': {
            // Below Pro a store cannot upload a clip, so the Editor shows the sample to try the layout.
            const own = input.plan === 'pro' ? safeUrl(s.video) : ''
            const video = own || (input.preview ? SAMPLE_VIDEO : '')
            if (!video) return out
            // An image URL, escaped into an attribute like every photo (no link check needed for <img>).
            const own_poster = typeof s.poster === 'string' && s.poster.trim() ? s.poster.trim() : ''
            const poster = own_poster || (video === SAMPLE_VIDEO ? SAMPLE_POSTER : firstImage)
            // The spec requires a poster: a live store with none (and no slide photo) draws the
            // full layout rather than showing visitors the platform's sample picture.
            if (!poster) return out
            return { extra_layout: 'video', hero_video: video, hero_poster: poster }
        }
        case 'editorial':
            return { extra_layout: 'editorial' }
        default:
            return out
    }
}

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000

/**
 * A promo's end, typed by the merchant as a Nairobi date and time (`2026-12-24T18:00`, as a
 * datetime-local input gives it). `promo_live` is false once it has passed, so the section is not
 * rendered; `ends_at` (UTC ISO) drives the browser countdown. Unreadable or empty: no countdown.
 */
export function promoEnds(raw: unknown, now: Date = new Date()): { promo_live: boolean; ends_at: string } {
    const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(raw.trim()) : null
    if (!m) return { promo_live: true, ends_at: '' }
    const [y, mo, d, h, mi] = m.slice(1).map(Number)
    const utc = Date.UTC(y, mo - 1, d, h, mi) - NAIROBI_OFFSET_MS
    const check = new Date(utc + NAIROBI_OFFSET_MS)
    if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return { promo_live: true, ends_at: '' }
    return { promo_live: utc > now.getTime(), ends_at: new Date(utc).toISOString() }
}

/** Shop the look: each item's product (dropped when gone) with its dot, clamped to the photo. */
export function shopLooks(items: unknown, products: unknown[]): { product: unknown; x: number; y: number }[] {
    const byId = new Map(products.map((p) => [(p as { id?: unknown })?.id, p]))
    return cleanItems(items, MAX_LOOK_ITEMS).flatMap((i) => {
        const product = byId.get(i.product)
        if (!product) return []
        return [{ product, x: typeof i.x === 'number' ? i.x : 50, y: typeof i.y === 'number' ? i.y : 50 }]
    })
}

const MAX_LOOK_ITEMS = 12
