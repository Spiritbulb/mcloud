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
        out.push(item)
    }
    return out
}
