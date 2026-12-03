// The org and the viewer's membership, loaded once per request and shared by the two org layouts
// and the Overview page (React cache() dedupes within one render). Service-role client: callers
// still decide what a missing row means (404); a session alone is not authorization.
import { cache } from 'react'
import { createClient } from '@mcloud/db/server'

export type OrgRow = {
    id: string
    name: string
    slug: string
    logo_url: string | null
    icon_url: string | null
    type: string
}

/** The org by slug, or null when there is none. Throws on a query error (an outage, not a 404). */
export const loadOrg = cache(async (slug: string): Promise<OrgRow | null> => {
    const supabase = await createClient()
    const { data, error } = await supabase
        .from('orgs')
        .select('id, name, slug, logo_url, icon_url, type')
        .eq('slug', slug)
        .maybeSingle()

    // A failed query is an outage or schema drift, not a missing org: surface it instead of a 404.
    if (error) throw new Error(`Loading org "${slug}" failed: ${error.message}`)
    return data
})

/** The user's role in the org, or null when they are not a member. Throws on a query error, like loadOrg. */
export const loadMembership = cache(async (orgId: string, userId: string): Promise<{ role: string } | null> => {
    const supabase = await createClient()
    const { data, error } = await supabase
        .from('org_members')
        .select('role')
        .eq('org_id', orgId)
        .eq('user_id', userId)
        .maybeSingle()

    if (error) throw new Error(`Loading membership for org "${orgId}" failed: ${error.message}`)
    return data
})

export type ShellUserInfo = { name: string; email: string; avatarUrl?: string }

/** Name, email and avatar for a shell's account menu, falling back to the session's values. */
export async function loadShellUser(user: { id: string; name?: string | null; email?: string | null }): Promise<ShellUserInfo> {
    const supabase = await createClient()
    const { data: row } = await supabase.from('users').select('name, email, avatar_url').eq('id', user.id).maybeSingle()
    return {
        name: row?.name ?? user.name ?? 'Account',
        email: row?.email ?? user.email ?? '',
        avatarUrl: row?.avatar_url ?? undefined,
    }
}
