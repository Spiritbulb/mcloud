// Small drawings of what each section and layout looks like, for the pickers. Plain data
// (no JSX) so a test can check every section and layout has one; sketch.tsx draws them in
// the store's colours. Each sketch is a 64 × 40 canvas (16:10). One drawing per choice,
// the same for every store layout: it shows the arrangement, the preview shows the look.

/** What a shape stands for. sketch.tsx maps each to a colour of the store's scheme. */
export type Tone =
    | 'bg'      // the page background: text on a photo, cards on a tinted band
    | 'ink'     // headings
    | 'text'    // body text
    | 'line'    // rules, outlines, map roads
    | 'panel'   // tinted surfaces: cards, bands, inputs
    | 'img'     // photos
    | 'button'  // buttons
    | 'accent'  // prices, stars, icons, pins

export type Shape =
    | { kind: 'rect'; x: number; y: number; w: number; h: number; tone: Tone; rx: number }
    | { kind: 'circle'; cx: number; cy: number; r: number; tone: Tone }
    | { kind: 'poly'; points: string; tone: Tone }

export type Sketch = readonly Shape[]

export const SKETCH_W = 64
export const SKETCH_H = 40

const r = (x: number, y: number, w: number, h: number, tone: Tone, rx = 0.5): Shape => ({ kind: 'rect', x, y, w, h, tone, rx })
const c = (cx: number, cy: number, radius: number, tone: Tone): Shape => ({ kind: 'circle', cx, cy, r: radius, tone })
const p = (points: string, tone: Tone): Shape => ({ kind: 'poly', points, tone })

/** A centred section heading. */
const title = (w = 28, y = 3.5): Shape => r((SKETCH_W - w) / 2, y, w, 3, 'ink')
/** A play button centred on (x, y). */
const play = (x: number, y: number, size: number): Shape[] => [
    c(x, y, size, 'bg'),
    p(`${x - size * 0.3},${y - size * 0.45} ${x - size * 0.3},${y + size * 0.45} ${x + size * 0.5},${y}`, 'img'),
]
const each = <T,>(xs: readonly T[], f: (x: T, i: number) => Shape[]): Shape[] => xs.flatMap(f)

/** Section types with no layout choice: one drawing each. */
const PLAIN: Record<string, Sketch> = {
    collections: [
        title(),
        ...each([4, 23.5, 43], (x) => [r(x, 10, 17, 26, 'img', 1.5), r(x + 3, 30, 11, 2.2, 'bg')]),
    ],
    featured: [
        title(),
        ...each([4, 18.5, 33, 47.5], (x) => [r(x, 9.5, 12.5, 17, 'img', 1), r(x, 28.5, 10, 1.6, 'text'), r(x, 32, 6, 1.6, 'accent')]),
    ],
    'all-products': [
        r(4, 3.5, 20, 3, 'ink'), r(48, 3.5, 12, 3, 'panel', 1.5),
        ...each([9.5, 24.5], (y) => each([4, 18.5, 33, 47.5], (x) => [r(x, y, 12.5, 10, 'img', 1), r(x, y + 11.5, 9, 1.4, 'text')])),
    ],
    gallery: [
        r(4, 4, 18, 20, 'img', 1), r(4, 26, 18, 10, 'img', 1),
        r(24, 4, 16, 12, 'img', 1), r(24, 18, 16, 18, 'img', 1),
        r(42, 4, 18, 22, 'img', 1), r(42, 28, 18, 8, 'img', 1),
    ],
    services: [
        r(4, 3, 22, 3, 'ink'),
        ...each([9.5, 19, 28.5], (y) => [r(4, y, 56, 8, 'panel', 1.5), r(7, y + 2, 20, 1.8, 'ink'), r(7, y + 5, 14, 1.3, 'text'), r(46, y + 2, 11, 4, 'button', 1)]),
    ],
    location: [
        r(4, 11, 10, 1.6, 'accent'), r(4, 15, 22, 3.5, 'ink'),
        c(5.5, 23.5, 1.4, 'accent'), r(8.5, 22.8, 17, 1.4, 'text'), r(8.5, 26, 12, 1.4, 'text'),
        r(4, 30, 14, 4, 'line', 1),
        r(32, 4, 28, 32, 'panel', 1.5), r(32, 14, 28, 1.2, 'line'), r(44, 4, 1.2, 32, 'line'), r(32, 27, 28, 1, 'line'),
        c(46, 19, 2.6, 'accent'), c(46, 19, 1, 'bg'),
    ],
}

/** Each layout option of each section, keyed by the option's stored value. */
export const LAYOUT_SKETCHES: Record<string, Record<string, Sketch>> = {
    hero: {
        full: [r(0, 0, 64, 40, 'img', 0), r(16, 13, 32, 4, 'bg'), r(21, 19.5, 22, 1.6, 'bg'), r(26, 25, 12, 4.5, 'button', 1)],
        split: [
            r(34, 4, 26, 32, 'img', 1.5),
            r(4, 12, 24, 3.5, 'ink'), r(4, 18, 22, 1.4, 'text'), r(4, 21, 17, 1.4, 'text'), r(4, 26, 11, 4, 'button', 1),
        ],
        minimal: [r(14, 11, 36, 4, 'ink'), r(18, 18, 28, 1.6, 'text'), r(22, 21.5, 20, 1.6, 'text'), r(26, 27, 12, 4, 'button', 1)],
        spotlight: [
            r(4, 12, 22, 3.5, 'ink'), r(4, 17.5, 10, 2, 'accent'), r(4, 22, 20, 1.4, 'text'), r(4, 27, 11, 4, 'button', 1),
            r(34, 5, 26, 30, 'panel', 2), r(38, 8, 18, 19, 'img', 1), r(38, 29.5, 11, 1.6, 'text'),
        ],
        slideshow: [
            r(0, 0, 64, 40, 'img', 0), r(14, 13, 36, 4, 'bg'), r(21, 19.5, 22, 1.6, 'bg'),
            r(2, 17.5, 3, 5, 'bg', 1), r(59, 17.5, 3, 5, 'bg', 1),
            c(28, 33, 1.3, 'bg'), c(32, 33, 1, 'bg'), c(36, 33, 1, 'bg'),
        ],
        editorial: [r(4, 5, 54, 8, 'ink'), r(4, 15, 38, 8, 'ink'), r(4, 28, 24, 1.4, 'text'), r(4, 31.5, 18, 1.4, 'text'), r(46, 26, 14, 9, 'img', 1)],
        collage: [
            r(4, 13, 18, 3.5, 'ink'), r(4, 19, 16, 1.4, 'text'), r(4, 24, 10, 4, 'button', 1),
            r(26, 4, 16, 20, 'img', 1), r(44, 4, 16, 13, 'img', 1), r(44, 19, 16, 17, 'img', 1), r(26, 26, 16, 10, 'img', 1),
        ],
        strip: [
            r(14, 5, 36, 4, 'ink'), r(20, 12, 24, 1.6, 'text'), r(26, 17, 12, 4, 'button', 1),
            ...each([-4, 12, 28, 44, 60], (x) => [r(x, 26, 14, 11, 'img', 1)]),
        ],
        video: [r(0, 0, 64, 40, 'img', 0), ...play(32, 15, 5), r(18, 25, 28, 3.5, 'bg'), r(26, 31, 12, 4, 'button', 1)],
    },
    story: {
        beside: [
            r(4, 5, 26, 30, 'img', 1.5),
            r(34, 9, 10, 1.6, 'accent'), r(34, 13, 22, 3.5, 'ink'),
            r(34, 19, 24, 1.4, 'text'), r(34, 22, 24, 1.4, 'text'), r(34, 25, 16, 1.4, 'text'), r(34, 29.5, 11, 4, 'button', 1),
        ],
        card: [
            r(0, 0, 64, 40, 'img', 0), r(15, 7, 34, 26, 'bg', 2),
            r(22, 12, 20, 3, 'ink'), r(20, 18, 24, 1.4, 'text'), r(22, 21, 20, 1.4, 'text'), r(26, 25.5, 12, 3.5, 'button', 1),
        ],
        text: [
            r(26, 5, 12, 1.6, 'accent'), r(14, 9, 36, 3.5, 'ink'),
            r(10, 16, 44, 1.4, 'text'), r(10, 19, 44, 1.4, 'text'), r(10, 22, 44, 1.4, 'text'), r(16, 25, 32, 1.4, 'text'),
            r(26, 30, 12, 4, 'button', 1),
        ],
    },
    columns: {
        icons: [title(), ...each([6, 26, 46], (x) => [c(x + 6, 15, 3.5, 'accent'), r(x, 21, 12, 2, 'ink'), r(x - 1, 25, 14, 1.3, 'text'), r(x + 1, 28, 10, 1.3, 'text')])],
        cards: [title(), ...each([4, 23.5, 43], (x) => [r(x, 10, 17, 26, 'panel', 2), c(x + 4.5, 15.5, 2.2, 'accent'), r(x + 2.5, 20.5, 11, 1.8, 'ink'), r(x + 2.5, 24.5, 12, 1.2, 'text'), r(x + 2.5, 27.5, 9, 1.2, 'text')])],
        steps: [title(), r(12, 16.6, 40, 0.8, 'line'), ...each([12, 32, 52], (x) => [c(x, 17, 3.5, 'button'), r(x - 6, 24, 12, 1.8, 'ink'), r(x - 7, 28, 14, 1.2, 'text')])],
    },
    faq: {
        accordion: [title(), ...each([10, 16.5, 23, 29.5], (y) => [r(8, y, 48, 5, 'panel', 1), r(11, y + 1.8, 26, 1.5, 'ink'), r(51, y + 2.1, 3, 0.8, 'text'), r(52.1, y + 1, 0.8, 3, 'text')])],
        beside: [
            r(4, 8, 18, 3.5, 'ink'), r(4, 14, 16, 1.4, 'text'), r(4, 17, 12, 1.4, 'text'),
            ...each([6, 13, 20, 27], (y) => [r(28, y, 32, 5.5, 'panel', 1), r(31, y + 2, 18, 1.5, 'ink'), r(55.5, y + 2.3, 2.5, 0.8, 'text')]),
        ],
        open: each([5, 17, 29], (y) => [r(4, y, 30, 2, 'ink'), r(4, y + 3.5, 54, 1.3, 'text'), r(4, y + 6, 40, 1.3, 'text')]),
    },
    testimonials: {
        cards: [title(), ...each([4, 23.5, 43], (x) => [
            r(x, 10, 17, 26, 'panel', 2), r(x + 2.5, 13, 8, 1.6, 'accent'),
            r(x + 2.5, 17.5, 12, 1.2, 'text'), r(x + 2.5, 20.5, 12, 1.2, 'text'), r(x + 2.5, 23.5, 8, 1.2, 'text'),
            c(x + 4.5, 30, 2, 'img'), r(x + 8, 29.4, 6, 1.3, 'ink'),
        ])],
        quote: [r(28, 5, 3, 4, 'accent', 0.8), r(33, 5, 3, 4, 'accent', 0.8), r(10, 13, 44, 2.4, 'ink'), r(14, 17.5, 36, 2.4, 'ink'), c(32, 27, 3, 'img'), r(26, 32, 12, 1.4, 'text')],
        chats: each([6, 24, 42], (x) => [
            r(x, 4, 16, 32, 'panel', 2),
            r(x + 2, 8, 10, 3, 'img', 1.5), r(x + 4, 13, 10, 3, 'button', 1.5), r(x + 2, 18, 9, 3, 'img', 1.5), r(x + 5, 23, 9, 3, 'button', 1.5),
        ]),
    },
    contact: {
        centred: [r(18, 8, 28, 3.5, 'ink'), r(20, 14, 24, 1.4, 'text'), r(23, 17, 18, 1.4, 'text'), r(22, 23, 20, 5, 'button', 2.5), r(25, 31.5, 14, 1.2, 'text')],
        beside: [
            r(4, 12, 22, 3.5, 'ink'), r(4, 18, 20, 1.4, 'text'), r(4, 21, 14, 1.4, 'text'),
            r(34, 7, 26, 26, 'panel', 2), r(38, 12, 18, 5, 'button', 2.5), r(38, 21, 18, 1.3, 'text'), r(38, 24.5, 14, 1.3, 'text'),
        ],
        photo: [r(0, 0, 64, 40, 'img', 0), r(14, 9, 36, 22, 'bg', 2), r(20, 13, 24, 3, 'ink'), r(22, 18.5, 20, 1.3, 'text'), r(23, 23, 18, 4.5, 'button', 2.2)],
    },
    logos: {
        row: [r(22, 9, 20, 2, 'text'), ...each([4, 15.5, 27, 38.5, 50], (x) => [r(x, 18, 10, 5, 'img', 1)])],
        scroll: [
            r(22, 5, 20, 2, 'text'),
            ...each([-3, 9, 21, 33, 45, 57], (x) => [r(x, 13, 10, 5, 'img', 1)]),
            ...each([3, 15, 27, 39, 51], (x) => [r(x, 23, 10, 5, 'img', 1)]),
        ],
        grid: [r(22, 4, 20, 2, 'text'), ...each([9.5, 23], (y) => each([4, 23.5, 43], (x) => [r(x, y, 17, 11, 'panel', 1), r(x + 4, y + 4, 9, 3, 'img', 1)]))],
    },
    video: {
        full: [title(), r(6, 9, 52, 28, 'img', 1.5), ...play(32, 23, 4.5)],
        beside: [
            r(4, 7, 32, 26, 'img', 1.5), ...play(20, 20, 4),
            r(40, 13, 20, 3.5, 'ink'), r(40, 19, 18, 1.4, 'text'), r(40, 22, 14, 1.4, 'text'), r(40, 27, 11, 4, 'button', 1),
        ],
        reels: [title(), ...each([8.5, 24.5, 40.5], (x) => [r(x, 9, 15, 28, 'img', 1.5), ...play(x + 7.5, 23, 2.6)])],
    },
    promo: {
        countdown: [
            r(0, 0, 64, 40, 'panel', 0), r(16, 5, 32, 3.5, 'ink'),
            ...each([12, 22.5, 33, 43.5], (x) => [r(x, 12, 9, 9, 'bg', 1.2), r(x + 2.5, 15, 4, 3, 'ink')]),
            r(22, 24.5, 20, 3.5, 'line', 1), r(26, 31, 12, 4, 'button', 1),
        ],
        offer: [
            r(4, 6, 26, 28, 'img', 1.5),
            r(36, 9, 12, 1.6, 'accent'), r(36, 13, 22, 5, 'ink'), r(36, 21, 18, 1.4, 'text'), r(36, 26, 12, 4, 'button', 1),
        ],
        banner: [r(0, 14, 64, 12, 'button', 0), r(10, 18.5, 30, 3, 'bg'), r(44, 17.5, 12, 5, 'bg', 1)],
    },
    'shop-look': {
        dots: [r(10, 3, 44, 34, 'img', 1.5), ...each([[22, 14], [40, 21], [29, 30]] as const, ([x, y]) => [c(x, y, 2.3, 'bg'), c(x, y, 1, 'accent')])],
        list: [
            r(4, 4, 30, 32, 'img', 1.5), c(14, 14, 1.9, 'bg'), c(26, 25, 1.9, 'bg'),
            ...each([7, 16.5, 26], (y) => [r(38, y, 7, 7, 'img', 1), r(47, y + 1.3, 12, 1.5, 'ink'), r(47, y + 4.3, 7, 1.5, 'accent')]),
        ],
    },
    signup: {
        email: [
            r(0, 0, 64, 40, 'panel', 0), r(16, 8, 32, 3.5, 'ink'), r(18, 14.5, 28, 1.4, 'text'),
            r(12, 20, 29, 6, 'bg', 1), r(14, 22.3, 12, 1.4, 'line'), r(42.5, 20, 10, 6, 'button', 1), r(22, 30.5, 20, 1.2, 'text'),
        ],
        whatsapp: [
            r(0, 0, 64, 40, 'panel', 0), r(29, 4, 6, 4, 'accent', 2), r(16, 11, 32, 3.5, 'ink'),
            r(12, 20, 29, 6, 'bg', 1), c(16, 23, 1.6, 'accent'), r(19.5, 22.3, 12, 1.4, 'line'), r(42.5, 20, 10, 6, 'button', 1), r(22, 30.5, 20, 1.2, 'text'),
        ],
    },
}

/** Shown for a section or layout with no drawing yet (a test keeps this from happening). */
export const FALLBACK_SKETCH: Sketch = [title(32, 9), r(12, 17, 40, 1.5, 'text'), r(16, 20.5, 32, 1.5, 'text'), r(26, 26, 12, 4, 'button', 1)]

/**
 * The drawing for a section type, or one of its layouts. Without a layout (or an unknown
 * one), a section with layouts shows its first: the one a new section starts with.
 */
export function sketchFor(type: string, layout?: string, defaultLayout?: string): Sketch {
    const layouts = LAYOUT_SKETCHES[type]
    if (layouts) {
        return (layout && layouts[layout]) || (defaultLayout && layouts[defaultLayout]) || Object.values(layouts)[0] || FALLBACK_SKETCH
    }
    return PLAIN[type] ?? FALLBACK_SKETCH
}

/** Whether `type` has a drawing of its own (not the fallback). */
export function hasSketch(type: string, layout?: string): boolean {
    if (layout !== undefined) return !!LAYOUT_SKETCHES[type]?.[layout]
    return type in PLAIN || type in LAYOUT_SKETCHES
}
