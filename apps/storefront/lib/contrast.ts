// WCAG 2.x contrast, for checking the dashboard's colour tokens in tests. Pure.

export type Rgb = [number, number, number]

function luminance([r, g, b]: Rgb): number {
    const lin = (c: number) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** Contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
}

/** The `--name: r g b;` tokens declared in the first `selector { ... }` block of a stylesheet. */
export function parseTokens(css: string, selector: ':root' | '.dark'): Record<string, Rgb> {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const esc = selector.replace('.', '\\.')
    const block = clean.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    const out: Record<string, Rgb> = {}
    for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*;/g)) {
        out[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])]
    }
    return out
}
