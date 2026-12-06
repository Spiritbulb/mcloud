'use server'

import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { revalidatePath } from 'next/cache'
import { sendEmail } from '@mcloud/mail'
import { inviteEmail } from '@mcloud/mail/templates'
import type { MemberRow } from './utils'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { requireStoreAccess } from '@mcloud/merchant/stores'
import { PLAN_LIMITS, isOverLimit, limitMessage } from '@mcloud/merchant/plans'

export async function getMembers(slug: string) {
    const session = await getSession()
    if (!session?.user) return { error: 'Not authenticated', members: [], invites: [], currentRole: null }

    // A server action is a public endpoint: check access here, not only in the settings layout.
    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found', members: [], invites: [], currentRole: null }

    const supabase = await createClient()

    const { data: store } = await supabase
        .from('stores')
        .select('id')
        .eq('slug', slug)
        .single()

    if (!store) return { error: 'Store not found', members: [], invites: [], currentRole: null }

    // Get members with user info
    const { data: members } = await supabase
        .from('store_members')
        .select('id, role, permissions, created_at, users(id, name, email, avatar_url)')
        .eq('store_id', store.id)
        .order('created_at', { ascending: true })

    // Cast permissions from Json to string[]
    const safeMembers: MemberRow[] = (members ?? []).map((m: any) => ({
        id: m.id,
        role: m.role,
        permissions: (m.permissions as string[] | null) ?? [],
        created_at: m.created_at,
        users: m.users as {
            id: string
            name: string | null
            email: string | null
            avatar_url: string | null
        }
    }
    ))


    // Get pending invites
    const { data: invites } = await supabase
        .from('store_invites')
        .select('id, email, role, created_at, expires_at, accepted_at')
        .eq('store_id', store.id)
        .is('accepted_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })

    // Current user's role in this store
    const currentMember = members?.find((m: any) => m.users?.id === session.user.id)

    return {
        storeId: store.id,
        members: safeMembers,
        invites: invites ?? [],
        currentRole: safeMembers.find((m) => m.users?.id === session.user.id)?.role ?? null,
    }
}

// ─── Invite member ─────────────────────────────────────────────────────────────

export async function inviteMember(formData: FormData) {
    const session = await getSession()
    if (!session?.user) return { error: 'Not authenticated' }

    const storeId = formData.get('storeId') as string
    const email = (formData.get('email') as string)?.trim().toLowerCase()
    const role = formData.get('role') as string

    if (!email || !role) return { error: 'Email and role are required' }
    if (!['admin', 'staff'].includes(role)) return { error: 'Invalid role' }

    const supabase = await createClient()

    // Verify caller is owner or admin
    const { data: caller } = await supabase
        .from('store_members')
        .select('role')
        .eq('store_id', storeId)
        .eq('user_id', session.user.id)
        .single()

    if (!caller || !['owner', 'admin'].includes(caller.role)) {
        return { error: 'You do not have permission to invite members' }
    }

    // Plan limit: a seat is consumed by each member AND each pending invite.
    const plan = await getStorePlan(storeId)
    const memberLimit = PLAN_LIMITS[plan].members
    if (Number.isFinite(memberLimit)) {
        const [{ count: memberCount }, { count: inviteCount }] = await Promise.all([
            supabase
                .from('store_members')
                .select('id', { count: 'exact', head: true })
                .eq('store_id', storeId),
            supabase
                .from('store_invites')
                .select('id', { count: 'exact', head: true })
                .eq('store_id', storeId)
                .is('accepted_at', null)
                .gt('expires_at', new Date().toISOString()),
        ])
        const used = (memberCount ?? 0) + (inviteCount ?? 0)
        if (isOverLimit(used, memberLimit)) {
            return { error: limitMessage(plan, 'team members', memberLimit) }
        }
    }

    // Check if already a member
    const { data: existingMember } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .single()

    if (existingMember) {
        const { data: alreadyMember } = await supabase
            .from('store_members')
            .select('id')
            .eq('store_id', storeId)
            .eq('user_id', existingMember.id)
            .single()

        if (alreadyMember) return { error: 'This person is already a member of this store' }
    }

    // Check for existing pending invite
    const { data: existingInvite } = await supabase
        .from('store_invites')
        .select('id')
        .eq('store_id', storeId)
        .eq('email', email)
        .is('accepted_at', null)
        .gt('expires_at', new Date().toISOString())
        .single()

    if (existingInvite) return { error: 'An invite has already been sent to this email' }

    // Rate limit: max 5 invites per store per day
    const dayAgo = new Date(Date.now() - 86400000).toISOString()
    const { count } = await supabase
        .from('store_invites')
        .select('*', { count: 'exact', head: true })
        .eq('store_id', storeId)
        .gte('created_at', dayAgo)

    if ((count ?? 0) >= 5) {
        return { error: 'Daily invite limit reached (5/day). Try again tomorrow.' }
    }

    // Get store name for the email
    const { data: store } = await supabase
        .from('stores')
        .select('name, slug, org:orgs(slug)')
        .eq('id', storeId)
        .single()

    // Get inviter name
    const { data: inviter } = await supabase
        .from('users')
        .select('name')
        .eq('id', session.user.id)
        .single()

    // Insert invite
    const { data: invite, error: inviteError } = await supabase
        .from('store_invites')
        .insert({
            store_id: storeId,
            email,
            role,
            invited_by: session.user.id,
        })
        .select('token')
        .single()

    if (inviteError) return { error: inviteError.message }

    const inviteUrl = `https://www.mcloud.co.ke/invite/${invite.token}`
    const sent = await sendEmail({
        to: email,
        ...inviteEmail({ targetName: store?.name ?? 'a store', inviterName: inviter?.name, role, url: inviteUrl }),
    })

    const orgSlug = (store?.org as any)?.slug
    if (orgSlug) revalidatePath(`/org/${orgSlug}/${store?.slug}/settings/members`)
    if (!sent.ok) return { error: 'The invite was saved, but the email could not be sent. Please try again later.' }
    return { success: true }
}

// ─── Update member permissions ─────────────────────────────────────────────────

export async function updateMemberPermissions(
    memberId: string,
    storeId: string,
    permissions: string[]
) {
    const session = await getSession()
    if (!session?.user) return { error: 'Not authenticated' }

    const supabase = await createClient()

    // Verify caller is owner or admin
    const { data: caller } = await supabase
        .from('store_members')
        .select('role')
        .eq('store_id', storeId)
        .eq('user_id', session.user.id)
        .single()

    if (!caller || !['owner', 'admin'].includes(caller.role)) {
        return { error: 'Not authorized' }
    }

    // Admins cannot edit owner permissions
    // Scoped to the store whose permission was just checked: without it, the owner of any store
    // could pass their own store id with a member id from another store.
    const { data: target } = await supabase
        .from('store_members')
        .select('role')
        .eq('id', memberId)
        .eq('store_id', storeId)
        .maybeSingle()
    if (!target) return { error: 'Member not found' }

    if (target?.role === 'owner' && caller.role !== 'owner') {
        return { error: 'Only owners can edit owner permissions' }
    }

    const { error } = await supabase
        .from('store_members')
        .update({ permissions })
        .eq('id', memberId)
        .eq('store_id', storeId)

    if (error) return { error: error.message }
    return { success: true }
}

// ─── Remove member ─────────────────────────────────────────────────────────────

export async function removeMember(memberId: string, storeId: string) {
    const session = await getSession()
    if (!session?.user) return { error: 'Not authenticated' }

    const supabase = await createClient()

    const { data: caller } = await supabase
        .from('store_members')
        .select('role')
        .eq('store_id', storeId)
        .eq('user_id', session.user.id)
        .single()

    if (!caller || !['owner', 'admin'].includes(caller.role)) {
        return { error: 'Not authorized' }
    }

    // Cannot remove owner
    // Scoped to the store whose permission was just checked: without it, the owner of any store
    // could pass their own store id with a member id from another store.
    const { data: target } = await supabase
        .from('store_members')
        .select('role')
        .eq('id', memberId)
        .eq('store_id', storeId)
        .maybeSingle()
    if (!target) return { error: 'Member not found' }

    if (target?.role === 'owner') return { error: 'Cannot remove the store owner' }

    // Admins cannot remove other admins
    if (caller.role === 'admin' && target?.role === 'admin') {
        return { error: 'Admins cannot remove other admins' }
    }

    const { error } = await supabase
        .from('store_members')
        .delete()
        .eq('id', memberId)
        .eq('store_id', storeId)

    if (error) return { error: error.message }
    return { success: true }
}

// ─── Revoke invite ─────────────────────────────────────────────────────────────

export async function revokeInvite(inviteId: string, storeId: string) {
    const session = await getSession()
    if (!session?.user) return { error: 'Not authenticated' }

    const supabase = await createClient()

    const { data: caller } = await supabase
        .from('store_members')
        .select('role')
        .eq('store_id', storeId)
        .eq('user_id', session.user.id)
        .single()

    if (!caller || !['owner', 'admin'].includes(caller.role)) {
        return { error: 'Not authorized' }
    }

    const { error } = await supabase
        .from('store_invites')
        .delete()
        .eq('id', inviteId)
        .eq('store_id', storeId)

    if (error) return { error: error.message }
    return { success: true }
}