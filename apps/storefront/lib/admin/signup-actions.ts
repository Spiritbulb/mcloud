'use server'
// The merchant's sign-up list (store_signups, filled by the Sign-up section). Every action checks
// the merchant manages the store (./access) and scopes each query by store_id.
import { createClient } from '@mcloud/db/server'
import { requireManagedStore } from './access'
import { signupsCsv } from '@/lib/signup-logic'

export interface SignupRow {
    id: string
    kind: 'email' | 'whatsapp'
    value: string
    created_at: string
}

// store_signups is newer than the generated database types.
type Untyped = { from: (t: string) => any } // eslint-disable-line @typescript-eslint/no-explicit-any
const table = async () => ((await createClient()) as unknown as Untyped).from('store_signups')

const MAX_ROWS = 5000

export async function listSignups(storeId: string): Promise<{ ok: true; rows: SignupRow[] } | { ok: false; error: string }> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    const { data, error } = await (await table())
        .select('id, kind, value, created_at')
        .eq('store_id', gate.storeId)
        .order('created_at', { ascending: false })
        .limit(MAX_ROWS)
    if (error) return { ok: false, error: 'Could not load your sign-ups.' }
    return { ok: true, rows: (data ?? []) as SignupRow[] }
}

export async function deleteSignup(storeId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    if (typeof id !== 'string' || !id) return { ok: false, error: 'Missing sign-up' }
    const { error } = await (await table()).delete().eq('store_id', gate.storeId).eq('id', id)
    return error ? { ok: false, error: 'Could not remove them. Try again.' } : { ok: true }
}

export async function exportSignups(storeId: string): Promise<{ ok: true; csv: string } | { ok: false; error: string }> {
    const list = await listSignups(storeId)
    if (!list.ok) return list
    return { ok: true, csv: signupsCsv(list.rows) }
}
