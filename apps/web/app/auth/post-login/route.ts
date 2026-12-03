// app/auth/post-login/route.ts
// Landing target after a successful WorkOS login (handleAuth redirects here). A
// Route Handler, NOT a page — it renders nothing and returns a real HTTP redirect,
// so there's no layout hydration racing with the redirect (which caused a
// client-side removeChild error when this was a Server Component page).
//
// Provider-agnostic: uses lib/auth, not WorkOS directly. Mirrors the identity into
// our users table and routes to the user's first org (or onboarding).
import { getCurrentUser } from '@mcloud/auth/server'
import { onAuthenticated } from '@mcloud/auth/callback'
import { LOGIN_URL } from '@mcloud/auth/routes'
import { localRedirect } from '@/lib/local-redirect'

export async function GET() {
    const user = await getCurrentUser()
    if (!user) return localRedirect(LOGIN_URL)

    const destination = await onAuthenticated(user)
    return localRedirect(destination)
}
