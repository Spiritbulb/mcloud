import { getSession } from '@mcloud/auth/server'
import { ensureUserRow } from '@mcloud/auth/callback'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { createClient } from '@mcloud/db/server'
import { redirect } from 'next/navigation'
import { storeSettingsUrl } from '@mcloud/merchant/storefront-url'
import { checkAccept } from '@/lib/org-invite-logic'

// Accepting a store invite: the link from the email the store's Members page sends. Same rules as
// org invites (app/invite/org): the signed-in account must be the address it was sent to, and the
// invite is claimed before the membership is written, so it can be used once.

function Message({ title, body }: { title: string; body: string }) {
    return (
        <div className="min-h-[100dvh] flex items-center justify-center px-4">
            <div className="text-center space-y-2 max-w-sm">
                <p className="text-lg font-semibold">{title}</p>
                <p className="text-sm text-muted-foreground">{body}</p>
            </div>
        </div>
    )
}

export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/invite/${token}`))

    const notFound = <Message title="Invite not found" body="This invite may have expired, been revoked or already been used. Ask for a new one." />

    const supabase = await createClient()
    const { data: invite } = await supabase
        .from('store_invites')
        .select('id, store_id, email, role, expires_at, accepted_at, token, stores(slug, org:orgs(slug))')
        .eq('token', token)
        .maybeSingle()

    const check = checkAccept(invite, session.user.email)
    if (!check.ok) {
        if (check.reason === 'wrong_account') {
            return (
                <Message
                    title="This invite is for another account"
                    body={`It was sent to ${check.invitedEmail}. Sign out, then open the link again and sign in with that address.`}
                />
            )
        }
        if (check.reason === 'accepted') return <Message title="Invite already used" body="This invite has already been accepted." />
        if (check.reason === 'expired') return <Message title="Invite expired" body="Ask the person who invited you to send a new one." />
        return notFound
    }

    const store = invite!.stores as { slug: string; org: { slug: string } | { slug: string }[] | null } | null
    if (!store || !invite!.store_id || !invite!.role) return notFound
    const userId = session.user.id

    // The membership row references users(id). Idempotent.
    await ensureUserRow(session.user)

    // Claim the invite first, conditionally, so a double click or a second tab cannot use it twice.
    const { data: claimed } = await supabase
        .from('store_invites')
        .update({ accepted_at: new Date().toISOString() })
        .eq('id', invite!.id)
        .is('accepted_at', null)
        .select('id')
        .maybeSingle()
    if (!claimed) return <Message title="Invite already used" body="This invite has already been accepted." />

    const { data: existing } = await supabase
        .from('store_members')
        .select('id')
        .eq('store_id', invite!.store_id)
        .eq('user_id', userId)
        .maybeSingle()

    if (!existing) {
        const { error } = await supabase
            .from('store_members')
            .insert({ store_id: invite!.store_id, user_id: userId, role: invite!.role, permissions: [] })
        if (error) {
            // Give the invite back so it can be retried.
            await supabase.from('store_invites').update({ accepted_at: null }).eq('id', invite!.id)
            console.error('[invite/store] membership insert failed', error.message)
            return <Message title="Something went wrong" body="We couldn't add you to the store. Please open the link again in a minute." />
        }
    }

    const org = Array.isArray(store.org) ? store.org[0] : store.org
    redirect(org?.slug ? storeSettingsUrl(org.slug, store.slug) : '/org')
}
