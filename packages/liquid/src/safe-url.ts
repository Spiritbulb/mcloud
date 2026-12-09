// The one check every merchant-written link passes before it reaches a shopper's page
// (button links, logo links, the gallery's link). Liquid templates use it as the
// `safe_url` filter, so a section cannot forget it. Pure.

const ALLOWED = /^(https?:\/\/|tel:|mailto:)/i

/**
 * The link if it is one we allow, else ''. Allowed: http(s), tel:, mailto:, wa.me links
 * (with or without https://) and paths on the store (`/…`, `#…`). Anything else, including
 * javascript:, data:, protocol-relative `//host` and links hiding control characters, is dropped.
 */
export function safeUrl(raw: unknown): string {
    if (typeof raw !== 'string') return ''
    const url = raw.trim()
    // A browser strips tabs and newlines inside a scheme ("java\tscript:"), so any control
    // character at all means no link.
    if (!url || url.length > 2000 || /[\u0000-\u001f\u007f\\]/.test(url)) return ''
    let out: string | null = null
    if (url.startsWith('#')) out = url
    else if (url.startsWith('/') && !url.startsWith('//')) out = url
    else if (/^wa\.me\//i.test(url)) out = `https://${url}`
    else if (ALLOWED.test(url)) out = url
    if (out === null) return ''
    // Quotes and angle brackets never belong in a link; encoding them keeps the attribute closed
    // even where a template forgets to escape.
    return out.replace(/"/g, '%22').replace(/'/g, '%27').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/ /g, '%20')
}
