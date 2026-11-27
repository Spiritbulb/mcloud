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
