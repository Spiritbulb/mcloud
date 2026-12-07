'use server'

import { getSession } from '@mcloud/auth/server'
import { ensureUserRow } from '@mcloud/auth/callback'
import { createOrgForUser, createStoreForUser, findManageableOrg } from '@mcloud/merchant/stores'
import { launchProblem } from './onboarding-logic'

export type LaunchResult =
    | { ok: false; error: string }
    | { ok: true; orgSlug: string; storeSlug: string }

/**
 * Create the person's first (or next) site. Uses an org they already own or administer, or
 * creates one named after the site so a brand-new user needs no separate organisation step.
 * The address comes from the name; the result says which one it got.
 */
export async function launchStore(input: { name: string }): Promise<LaunchResult> {
    const session = await getSession()
    if (!session?.user) return { ok: false, error: 'Please sign in again' }

    const problem = launchProblem(input)
    if (problem) return { ok: false, error: problem }

    const user = session.user
    // The users row must exist before org/store rows that reference it.
    await ensureUserRow(user)

    let org = await findManageableOrg(user.id)
    if (!org) {
        const created = await createOrgForUser(input.name, user.id)
        if (created.error || !created.org) return { ok: false, error: created.error ?? 'Could not create organisation' }
        org = created.org
    }

    const result = await createStoreForUser({ orgId: org.id, name: input.name }, user.id)
    if (result.error || !result.slug) return { ok: false, error: result.error ?? 'Could not create your site' }

    return { ok: true, orgSlug: org.slug, storeSlug: result.slug }
}
