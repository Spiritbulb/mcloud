// app/(merchant)/org/_lib/redirect.ts
import { getCurrentUser } from '@mcloud/auth/server'
import { LOGIN_URL } from '@mcloud/auth/routes'
import { firstOrgSlug } from '@/lib/first-org'
import { localRedirect } from '@/lib/local-redirect'


export async function redirectToOrgPath(rest: string) {
    const user = await getCurrentUser()
    if (!user) {
        return localRedirect(LOGIN_URL, { next: `/org${rest}` })
    }

    const orgSlug = await firstOrgSlug(user.id)

    if (orgSlug) {
        return localRedirect(`/org/${orgSlug}${rest}`)
    }

    return localRedirect('/org/onboarding', rest ? { next: rest } : undefined)
}