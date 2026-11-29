import 'server-only'
import { createClient } from '@mcloud/db/server'
import { reachRecipientIds, type ReachTokenRow } from './promo-logic'

const PAGE = 1000

/** Every Reach-labelled token row, paged past PostgREST's 1000-row default cap. */
async function reachTokenRows(): Promise<ReachTokenRow[]> {
    const supabase = await createClient()
    const rows: ReachTokenRow[] = []
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
            .from('device_push_tokens')
            .select('user_id, expo_push_token, app')
            .eq('app', 'reach')
            .order('user_id')
            .order('expo_push_token')
            .range(from, from + PAGE - 1)
        if (error) throw new Error(`token lookup failed: ${error.message}`)
        rows.push(...(data ?? []))
        if ((data?.length ?? 0) < PAGE) return rows
    }
}

async function optedOutAmong(userIds: string[]): Promise<Set<string>> {
    const supabase = await createClient()
    const out = new Set<string>()
    for (let i = 0; i < userIds.length; i += 200) {
        const { data, error } = await supabase
            .from('reach_profiles')
            .select('user_id')
            .in('user_id', userIds.slice(i, i + 200))
            .eq('marketing_push_opt_out', true)
        if (error) throw new Error(`opt-out lookup failed: ${error.message}`)
        for (const p of data ?? []) out.add(p.user_id)
    }
    return out
}

/** User ids a Reach promotion reaches right now. Server-only: never send these to the browser. */
export async function getReachRecipientIds(): Promise<string[]> {
    const rows = await reachTokenRows()
    const withToken = [...new Set(rows.map((r) => r.user_id))]
    return reachRecipientIds(rows, await optedOutAmong(withToken))
}

/** Whether one user would get a Reach promotion, and if not, why. */
export async function getSelfStatus(userId: string): Promise<{ hasToken: boolean; optedOut: boolean }> {
    const supabase = await createClient()
    const [tokens, profile] = await Promise.all([
        supabase.from('device_push_tokens').select('user_id', { count: 'exact', head: true }).eq('user_id', userId).eq('app', 'reach'),
        supabase.from('reach_profiles').select('marketing_push_opt_out').eq('user_id', userId).maybeSingle(),
    ])
    return { hasToken: (tokens.count ?? 0) > 0, optedOut: profile.data?.marketing_push_opt_out === true }
}
