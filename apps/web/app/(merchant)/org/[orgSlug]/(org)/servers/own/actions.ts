'use server'
// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/actions.ts
// Adds a machine the person already runs. For platform admins only for now: session, then platform
// admin, then the org (the admin must be a member of it), then the name. actions-auth.test.ts pins it.
import { revalidatePath } from 'next/cache'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { recordAudit } from '@/lib/audit'
import { isPlatformAdmin } from '@/lib/platform-admin'
import { ownServerTitleError } from '@/lib/own-server-logic'
import { agentInstallConfig } from '@/lib/server-agent/agent-cloud-init'
import { issueEnrolment } from '@/lib/server-agent/enrolment-db'
import { reinstallCommand } from '@/lib/server-agent/install-script'
import { createOwnServerRow, getOrgRole, serverBackend } from '@/lib/servers-db'

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string }

const fail = (error: string): ActionResult<never> => ({ ok: false, error })

/** Creates the own server's row and a one-time enrolment token; returns the command to run on the machine (sudo after the pipe). */
export async function addOwnServerAction(orgSlug: string, title: string): Promise<ActionResult<{ uuid: string; command: string }>> {
    const session = await getSession()
    if (!session?.user) return fail('Your session has ended. Sign in again.')
    const userId = session.user.id
    if (!(await isPlatformAdmin(userId))) return fail('This page was not found.')

    const supabase = await createClient()
    const { data: org } = await supabase.from('orgs').select('id, slug').eq('slug', String(orgSlug)).maybeSingle()
    if (!org || !(await getOrgRole(org.id, userId))) return fail('This page was not found.')

    const name = String(title ?? '').trim()
    const titleError = ownServerTitleError(name)
    if (titleError) return fail(titleError)
    const install = agentInstallConfig(process.env)
    if (!install) return fail("The panel agent can't be installed from this platform yet.")

    try {
        const server = await createOwnServerRow({ orgId: org.id, title: name, createdBy: userId, backend: serverBackend() })
        const { token } = await issueEnrolment(server.id, userId)
        await recordAudit({
            actor: { id: userId, email: session.user.email },
            action: 'server.own.add',
            targetType: 'server',
            targetId: server.id,
            summary: `Added own server "${name}" to org ${org.slug}`,
            after: { orgId: org.id, serverId: server.id, title: name },
        })
        revalidatePath(`/org/${org.slug}/servers`)
        return { ok: true, data: { uuid: server.uuid, command: reinstallCommand(install.platformUrl, token, { sudo: true }) } }
    } catch (e) {
        console.error('add own server failed', e)
        return fail('Something went wrong on our side. Try again in a moment.')
    }
}
