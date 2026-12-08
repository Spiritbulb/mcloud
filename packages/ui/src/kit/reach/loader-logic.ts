// The Reach logo animation, as pure frames: `reachFrame(t)` says where every shape of the loader is at
// `t` seconds, and `ReachLoader` (loader.tsx) only paints them. The story, in 2.8 s:
//
//   0.00  the R mark pops in between its two gold bars
//   0.35  the bars squeeze in (wind-up)
//   0.52  rubber stretch: the lower bar runs left with a stretched REEEAA rising along it, the upper
//         bar runs right; C then H drop out of it at 0.67 s
//   0.92  the lower bar stops at its farthest point and pulls straight back into three mechanical snaps:
//         one A clicks out, a beat, then E, E (no settle in between, or it reads as a false start)
//   1.75  a slow shine sweeps the wordmark and warms the gold
//
// Coordinates are those of apps/storefront/public/brand/reach-wordmark-*.svg, so the last frame is the
// wordmark exactly; the start frame is reach-mark-*.svg scaled 1.2 about the bars' meeting point (x 1243).

export const REACH_LOADER_DURATION = 2.8

/** Every move before the shine is designed on a faster clock and slowed evenly by K. */
const K = 1.15
/** The shine runs on real time so it can take its time. */
const SHINE: [number, number] = [1.75, 2.6]

const MID = 1243
/** Lower bar's left edge: fully stretched (REEEAA), farthest point of the stretch, final (REA). */
const LS = -1099
const LMIN = -1350
const LF = 56
/** Inner time the compress starts: the stretch's farthest point. */
const CMP = 0.8
/** The three snaps: start, end, how far the bar's left edge moves. A, then a beat, then E, E. */
const SNAPS: [number, number, number][] = [[0.8, 1.04, 455], [1.16, 1.27, 350], [1.27, 1.38, 350]]

export const MARK_GOLD = '#C0B243'
export const WORDMARK_GOLD = '#BFB082'
const WARM_GOLD = '#E8DCAE'

export type Box = { x: number; y: number; w: number; h: number }
export type Shape = { transform: string; opacity: number }

export type ReachFrame = {
    viewBox: string
    world: Shape
    gold: string
    bottomBar: Box
    topBar: Box
    /** Letters rising from the lower bar are clipped above this y; C and H dropping from the upper one, below `clipDownY`. */
    clipUpY: number
    clipDownY: number
    markR: Shape
    wordR: Shape
    /** E1, E2, E3, A1, A2 (see LETTERS). */
    letters: Shape[]
    /** C, H. */
    ch: Shape[]
    shine: Shape
}

/**
 * Letters that rise from the lower bar, each drawn at its final place (`fx`, width `w`). `dx` is its offset in the
 * stretched REEEAA, `moves` says which snaps carry it, and `gone` is the snap after which it has merged into its twin.
 */
export const LETTERS = [
    { id: 'E1', fx: 482, w: 290, dx: -1155, moves: [1, 1, 1], gone: 2 },
    { id: 'E2', fx: 482, w: 290, dx: -805, moves: [1, 1, 0], gone: 1 },
    { id: 'E3', fx: 482, w: 290, dx: -455, moves: [1, 0, 0] },
    { id: 'A1', fx: 813, w: 415, dx: -455, moves: [1, 0, 0], gone: 0 },
    { id: 'A2', fx: 813, w: 415, dx: 0, moves: [0, 0, 0] },
] as const satisfies readonly { id: string; fx: number; w: number; dx: number; moves: number[]; gone?: number }[]

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (x: number) => x * x * (3 - 2 * x)
const outCubic = (x: number) => 1 - (1 - x) ** 3
const back = (x: number, s = 1.7) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2
const rubber = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - 2 ** (-9 * x) * Math.cos(x * Math.PI * 3.2))
const bump = (t: number, c: number, w: number) => {
    const u = (t - c) / w
    return Math.abs(u) >= 1 ? 0 : (1 - u * u) ** 2
}
/** A mechanical snap: accelerate into place, hard stop, a tiny recoil. */
const snap = (u: number) => (u <= 0 ? 0 : u < 0.78 ? (u / 0.78) ** 3 : 1 + 0.03 * Math.sin((Math.PI * (u - 0.78)) / 0.22))
const snapK = (t: number, k: number) => snap(seg(t, SNAPS[k][0], SNAPS[k][1]))
const squash = (t: number) => smooth(seg(t, 0.3, 0.45)) * (1 - smooth(seg(t, 0.45, 0.53)))
const clack = (t: number) => SNAPS.reduce((a, s) => a + bump(t, s[0] + (s[1] - s[0]) * 0.8, 0.05), 0)
const PMIN = (LMIN - LS) / (LF - LS)

/** The lower bar's left edge at inner time t: out to LMIN and stop, then the pull back from there is the first snap. */
function leftEdge(t: number) {
    if (t < CMP) return lerp(1002, LMIN, outCubic(seg(t, 0.45, CMP)))
    return LMIN + (LS - LMIN) * snapK(t, 0) + SNAPS.reduce((a, s, k) => a + s[2] * snapK(t, k), 0)
}

/** When each letter starts rising: once the bar has run past it. */
const APPEAR = LETTERS.map(l => {
    for (let t = 0.45; t < CMP; t += 0.002) if (leftEdge(t) <= l.fx + l.dx - 230) return t
    return CMP
})

function layout(t: number) {
    const sq = squash(t)
    let bl = leftEdge(t)
    let br = lerp(1484, MID, back(seg(t, 0.45, 0.75)))
    bl = MID - (MID - bl) * (1 - 0.12 * sq)
    br = MID + (br - MID) * (1 - 0.12 * sq)
    // Rubber: a bar gets thinner as it stretches.
    const bh = lerp(94, clamp(58 * Math.sqrt(1187 / (br - bl)), 34, 110), smooth(seg(t, 0.45, 0.7))) * (1 + 0.16 * sq) * (1 + 0.12 * clack(t))
    const bcy = lerp(560, 634, back(seg(t, 0.45, 0.72))) - 16 * sq
    const bottomBar = { x: bl, y: bcy - bh / 2, w: br - bl, h: bh }

    let tl = lerp(1002, MID, back(seg(t, 0.48, 0.78)))
    let tr = lerp(1484, 2076, rubber(seg(t, 0.48, 1.08)))
    tl = MID - (MID - tl) * (1 - 0.12 * sq)
    tr = MID + (tr - MID) * (1 - 0.12 * sq)
    const gulp = 1 + 0.24 * bump(t, 0.58, 0.08) + 0.2 * bump(t, 0.66, 0.08)
    const th = lerp(94, clamp(58 * Math.sqrt(833 / (tr - tl)), 34, 110), smooth(seg(t, 0.48, 0.72))) * (1 + 0.16 * sq) * gulp
    const tcy = lerp(202, 133, back(seg(t, 0.48, 0.75))) + 16 * sq
    const topBar = { x: tl, y: tcy - th / 2, w: tr - tl, h: th }

    // The R rides the lower bar's left end, morphing from the mark's bold R to the wordmark's.
    const m = smooth(seg(t, 0.48, 0.85))
    const rh = lerp(384, 411, m) * (1 - 0.1 * sq)
    const base = lerp(575, 522, smooth(seg(t, 0.45, 0.72))) - 16 * sq
    const r = { x: bl + lerp(86, 1, m), y: base - rh, w: lerp(339.6, 325, m), h: rh, base, mark: 1 - smooth(seg(t, 0.5, 0.72)) }

    const p = (leftEdge(Math.min(t, CMP - 0.001)) - LS) / (LF - LS)
    const letters = LETTERS.map((l, i) => {
        const shown = t >= APPEAR[i]
        const dy = shown ? 520 * (1 - back(seg(t, APPEAR[i], APPEAR[i] + 0.24), 2)) : 520
        const gone = 'gone' in l && t >= SNAPS[l.gone][1]
        const x = t < CMP
            ? l.dx * (1 - p)
            : l.dx * (1 - PMIN * (1 - snapK(t, 0))) + SNAPS.reduce((a, s, k) => a + l.moves[k] * s[2] * snapK(t, k), 0)
        return { x, y: dy, opacity: shown && !gone ? 1 : 0 }
    })
    const ch = [0.58, 0.66].map(at => ({ y: t < at ? -520 : -520 * (1 - back(seg(t, at, at + 0.28), 2.4)), opacity: t < at ? 0 : 1 }))
    return { bottomBar, topBar, r, letters, ch }
}

function camera(t: number, aspect: number) {
    const a = smooth(seg(t, 0.4, 0.62))
    // Zooming back in follows the bar's left edge, so the frame never closes faster than the letters do.
    const b = Math.min(smooth(seg(t, 0.8, 1.45)), t < CMP ? 0 : clamp((leftEdge(t) - LMIN) / (LF - LMIN), 0, 1))
    const cx = lerp(lerp(MID, 340, a), 1066, b)
    const cy = lerp(383, 385, b)
    const needH = lerp(lerp(560, 700, a), 640, b)
    const w = Math.max(lerp(lerp(2000, 3950, a), 2320, b), needH * aspect)
    const h = w / aspect
    return `${r2(cx - w / 2)} ${r2(cy - h / 2)} ${r2(w)} ${r2(h)}`
}

const r2 = (x: number) => Math.round(x * 100) / 100
const hex = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
export function mixColor(a: string, b: string, k: number) {
    const [x, y] = [hex(a), hex(b)]
    return '#' + x.map((v, i) => Math.round(lerp(v, y[i], k)).toString(16).padStart(2, '0')).join('').toUpperCase()
}
/** Lean against the motion, pivoting on the baseline. */
function skew(v: number, cx: number, by: number) {
    const k = r2(clamp(v * 0.003, -12, 12))
    return k === 0 ? '' : `translate(${r2(cx)},${r2(by)}) skewX(${k}) translate(${r2(-cx)},${r2(-by)}) `
}

/** Where everything is at `time` seconds (0 to REACH_LOADER_DURATION), in a viewport of the given width/height. */
export function reachFrame(time: number, aspect = 2.4): ReachFrame {
    const T0 = clamp(time, 0, REACH_LOADER_DURATION)
    const t = T0 / K
    const dt = 0.016
    const o = layout(t)
    const q = layout(Math.max(0, t - dt))
    const moving = t > dt && t < CMP

    const pop = lerp(0.55, 1, back(seg(t, 0, 0.3), 2))
    const glow = 0.45 * bump(T0, (SHINE[0] + SHINE[1]) / 2 + 0.05, 0.42)
    const gold = mixColor(mixColor(MARK_GOLD, WORDMARK_GOLD, smooth(seg(t, 0.48, 0.98))), WARM_GOLD, glow)

    const lean = moving ? skew((o.r.x - q.r.x) / dt, o.r.x + o.r.w / 2, o.r.base) : ''
    const fit = (nx: number, ny: number, nw: number, nh: number) =>
        `${lean}translate(${r2(o.r.x)},${r2(o.r.y)}) scale(${r2(o.r.w / nw * 1e4) / 1e4},${r2(o.r.h / nh * 1e4) / 1e4}) translate(${-nx},${-ny})`

    const sh = seg(T0, SHINE[0], SHINE[1])
    return {
        viewBox: camera(t, aspect),
        world: { transform: `translate(${MID},383) scale(${r2(pop * 1e4) / 1e4}) translate(${-MID},-383)`, opacity: smooth(seg(t, 0, 0.12)) },
        gold,
        bottomBar: o.bottomBar,
        topBar: o.topBar,
        clipUpY: o.bottomBar.y,
        clipDownY: o.topBar.y + o.topBar.h,
        markR: { transform: fit(383, 355, 283, 320), opacity: o.r.mark },
        wordR: { transform: fit(57, 111, 325, 411), opacity: 1 - o.r.mark },
        letters: o.letters.map((l, i) => {
            const v = (l.x - q.letters[i].x) / dt
            const lx = LETTERS[i]
            return { transform: `translate(${r2(l.x)},${r2(l.y)}) ${moving ? skew(v, lx.fx + lx.w / 2, 522) : ''}`.trim(), opacity: l.opacity }
        }),
        ch: o.ch.map(c => ({ transform: `translate(0,${r2(c.y)})`, opacity: c.opacity })),
        shine: { transform: `translate(${r2(lerp(-800, 2600, smooth(sh)))},0) skewX(-22)`, opacity: sh > 0 && sh < 1 ? 1 : 0 },
    }
}
