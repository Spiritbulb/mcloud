// Every member/invite query that picks a row by the id the client sent must also be scoped to the
// store whose permission was checked. Without that, the owner of any store could remove or
// re-permission members of every other store (found in the 2026-12-04 review).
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

for (const table of ['store_members', 'store_invites']) {
    test(`${table} queries by a client-sent id are scoped to the store`, () => {
        const byId = chains(table).filter((c) => /\.eq\('id', (memberId|inviteId)\)/.test(c))
        assert.ok(byId.length > 0, `expected ${table} lookups by id`)
        for (const c of byId) {
            assert.match(c, /\.eq\('store_id', storeId\)/, `unscoped ${table} query:\n${c}`)
        }
    })
}

test('getMembers checks the caller can access the store before listing members', () => {
    const body = src.slice(src.indexOf('export async function getMembers'), src.indexOf('export async function inviteMember'))
    assert.match(body, /requireStoreAccess\(slug, session\.user\.id\)/)
})
