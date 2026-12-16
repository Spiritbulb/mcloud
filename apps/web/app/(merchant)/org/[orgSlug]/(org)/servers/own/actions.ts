'use server'
// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/actions.ts
// Adds a machine the person already runs. Session, then the org and the caller's role in it (owners,
// admins, and platform admins who are members), then the name, then the org's own-server limit
// (platform admins are not held to it). The write is audited. actions-auth.test.ts pins the order.
import { revalidatePath } from 'next/cache'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { recordAudit } from '@/lib/audit'
import { isPlatformAdmin } from '@/lib/platform-admin'
import { canAddOwnServer, ownServerLimitError, ownServerTitleError } from '@/lib/own-server-logic'
import { agentInstallConfig } from '@/lib/server-agent/agent-cloud-init'
import { issueEnrolment } from '@/lib/server-agent/enrolment-db'
import { reinstallCommand } from '@/lib/server-agent/install-script'
import { countOrgOwnServers, createOwnServerRow, getOrgRole, serverBackend } from '@/lib/servers-db'

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string }

const fail = (error: string): ActionResult<never> => ({ ok: false, error })

/** Creates the own server's row and a one-time enrolment token; returns the command to run on the machine (sudo after the pipe). */
export async function addOwnServerAction(orgSlug: string, title: string): Promise<ActionResult<{ uuid: string; command: string }>> {
    const session = await getSession()
    if (!session?.user) return fail('Your session has ended. Sign in again.')
    const userId = session.user.id

    const supabase = await createClient()
    const { data: org } = await supabase.from('orgs').select('id, slug').eq('slug', String(orgSlug)).maybeSingle()
    if (!org) return fail('This page was not found.')
    const role = await getOrgRole(org.id, userId)
    if (!role) return fail('This page was not found.')
    const platformAdmin = await isPlatformAdmin(userId)
    if (!canAddOwnServer(role, platformAdmin)) return fail('Only owners and admins of this organization can add a server.')

    const name = String(title ?? '').trim()
    const titleError = ownServerTitleError(name)
    if (titleError) return fail(titleError)
    const install = agentInstallConfig(process.env)
    if (!install) return fail("The panel agent can't be installed from this platform yet.")

    try {
        const count = await countOrgOwnServers(org.id)
        const limitError = ownServerLimitError(count, platformAdmin)
        if (limitError) return fail(limitError)
        const server = await createOwnServerRow({ orgId: org.id, title: name, createdBy: userId, backend: serverBackend() })
        const { token } = await issueEnrolment(server.id, userId)
        await recordAudit({
            actor: { id: userId, email: session.user.email },
            action: 'server.own.add',
            targetType: 'server',
            targetId: server.id,
            summary: `Added own server "${name}" to org ${org.slug}`,
            after: { orgId: org.id, serverId: server.id, title: name, role, platformAdmin, ownServersBefore: count },
        })
        revalidatePath(`/org/${org.slug}/servers`)
        return { ok: true, data: { uuid: server.uuid, command: reinstallCommand(install.platformUrl, token, { sudo: true }) } }
    } catch (e) {
        console.error('add own server failed', e)
        return fail('Something went wrong on our side. Try again in a moment.')
    }
}
