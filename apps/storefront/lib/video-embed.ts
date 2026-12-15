// A merchant pastes a YouTube or TikTok link; the Video section embeds it. The embed URL is built
// from the parsed id only, never from the link itself, so nothing the merchant writes reaches an
// iframe's src. Short TikTok share links (vm.tiktok.com) carry no id and are not supported. Pure.

export type VideoEmbed = { provider: 'youtube' | 'tiktok'; id: string; vertical: boolean; src: string }

const YT_ID = /^[A-Za-z0-9_-]{11}$/
const TT_ID = /^\d{6,25}$/
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const TT_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'])

export function videoEmbed(raw: unknown): VideoEmbed | null {
    if (typeof raw !== 'string' || !raw.trim()) return null
    let url: URL
    try {
        const t = raw.trim()
        url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`)
    } catch {
        return null
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    const host = url.hostname.toLowerCase()
    const parts = url.pathname.split('/').filter(Boolean)
    const yt = (id: string | null | undefined, vertical = false): VideoEmbed | null =>
        id && YT_ID.test(id) ? { provider: 'youtube', id, vertical, src: `https://www.youtube-nocookie.com/embed/${id}` } : null

    if (host === 'youtu.be') return yt(parts[0])
    if (YT_HOSTS.has(host)) {
        if (parts[0] === 'watch') return yt(url.searchParams.get('v'))
        if (parts[0] === 'shorts') return yt(parts[1], true)
        if (parts[0] === 'embed' || parts[0] === 'live') return yt(parts[1])
        return null
    }
    if (TT_HOSTS.has(host)) {
        const i = parts.indexOf('video')
        const id = i >= 0 ? parts[i + 1] : undefined
        return id && TT_ID.test(id) ? { provider: 'tiktok', id, vertical: true, src: `https://www.tiktok.com/embed/v2/${id}` } : null
    }
    return null
}
