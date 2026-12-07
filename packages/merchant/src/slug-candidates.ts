// A store's address (slug) comes from its name, so nobody types one: the plain name, then -2, -3 ...
// Pure: uniqueness is decided by the caller against the database (see pickFreeSlug).
import { slugFromName, slugProblem } from './slug'

const MAX_BASE = 40

export function baseFromName(name: string): string {
    let base = slugFromName(name).slice(0, MAX_BASE).replace(/-+$/g, '')
    if (!base) return 'my-store'
    if (base.length < 3) base = `${base}-site`
    if (slugProblem(base)) base = `${base}-store` // reserved words such as "admin" or "orders"
    return base
}

/** Ordered candidates: the plain slug, then -2 .. -9, then random 4 digit suffixes. All pass slugProblem. */
export function slugCandidates(name: string, random: () => number = Math.random): string[] {
    const base = baseFromName(name)
    const out = [base]
    for (let n = 2; n <= 9; n++) out.push(`${base}-${n}`)
    for (let i = 0; i < 3; i++) out.push(`${base}-${1000 + Math.floor(random() * 9000)}`)
    return [...new Set(out)].filter((c) => slugProblem(c) === null)
}

/** The first candidate not in `taken`, or null when every candidate is used. */
export function pickFreeSlug(candidates: string[], taken: ReadonlySet<string>): string | null {
    return candidates.find((c) => !taken.has(c)) ?? null
}

type Db = any

/**
 * The address a new store named `name` gets: the first candidate no store has, also skipping
 * `alsoTaken` (slugs lost to a race since the last read). Null when the read failed or every
 * candidate is used.
 */
export async function freeSlugForName(db: Db, name: string, alsoTaken: ReadonlySet<string> = new Set()): Promise<string | null> {
    const candidates = slugCandidates(name)
    const { data, error } = await db.from('stores').select('slug').in('slug', candidates)
    if (error || !data) return null
    const taken = new Set<string>([...alsoTaken, ...data.map((r: { slug: string }) => r.slug)])
    return pickFreeSlug(candidates, taken)
}
