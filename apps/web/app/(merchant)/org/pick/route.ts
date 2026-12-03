// app/(merchant)/org/pick/route.ts
// /org/pick is no longer the hub — redirect to the user's first org (or onboarding).
// Route Handler (not a page) so the redirect is a clean HTTP redirect.
import { getCurrentUser } from '@mcloud/auth/server'
import { LOGIN_URL } from '@mcloud/auth/routes'
import { dashboardPath } from '@/lib/first-org'
import { localRedirect } from '@/lib/local-redirect'

export async function GET() {
    const user = await getCurrentUser()
    if (!user) return localRedirect(LOGIN_URL)

    return localRedirect(await dashboardPath(user.id))
}
