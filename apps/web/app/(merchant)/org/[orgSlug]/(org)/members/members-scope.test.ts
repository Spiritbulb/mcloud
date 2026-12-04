// Every member/invite query that picks a row by the id the client sent must also be scoped to the
// org whose permission was checked. Without that, an owner of org A could pass A's id and a row id
// from org B, and promote themselves to admin of B (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, 'actions.ts'), 'utf8')

/** Each `.from('<table>')` chain, up to where the statement ends. */
function chains(table: string): string[] {
    const out: string[] = []
    const re = new RegExp(`\\.from\\('${table}'\\)`, 'g')
    for (const m of src.matchAll(re)) {
        const rest = src.slice(m.index)
        const end = rest.search(/\n\s*\n|\n\s*(if|const|return|revalidatePath|await)\b/)
        out.push(end === -1 ? rest : rest.slice(0, end))
    }
    return out
}

for (const table of ['org_members', 'org_invites']) {
    test(`${table} queries by a client-sent id are scoped to the org`, () => {
        const byId = chains(table).filter((c) => /\.eq\('id',/.test(c))
        assert.ok(byId.length > 0, `expected ${table} lookups by id`)
        for (const c of byId) {
            assert.match(c, /\.eq\('org_id', orgId\)/, `unscoped ${table} query:\n${c}`)
        }
    })
}
