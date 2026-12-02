// @route-kind: member
// apps/web/app/api/org/[orgSlug]/servers/[uuid]/route.ts
// Start, stop and restart are server actions now (servers/[uuid]/actions.ts powerAction).
import { NextResponse, type NextRequest } from 'next/server'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { getOrgRole, getServerRow, listOrgServerUuids, syncServerCache } from '@/lib/servers-db'
import { deleteServerNow } from '@/lib/server-lifecycle-deps'
import {
  getServerDetail,
  renameServer,
} from '@/lib/upcloud'

async function resolveOrgAndAuthorize(orgSlug: string, userId: string, requireManage: boolean) {
  const supabase = await createClient()
  const { data: org } = await supabase.from('orgs').select('id').eq('slug', orgSlug).single()
  if (!org) return { error: NextResponse.json({ error: 'Org not found' }, { status: 404 }) }

  const role = await getOrgRole(org.id, userId)
  if (!role) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  if (requireManage && role !== 'owner' && role !== 'admin') {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }

  return { org }
}

async function assertOwnsServer(orgId: string, uuid: string) {
  const uuids = await listOrgServerUuids(orgId)
  return uuids.includes(uuid)
}

// GET — server detail (IP addresses etc.), for the drawer
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; uuid: string }> },
) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug, uuid } = await params
  const { org, error } = await resolveOrgAndAuthorize(orgSlug, session.user.id, false)
  if (error) return error

  if (!(await assertOwnsServer(org!.id, uuid))) {
    return NextResponse.json({ error: 'Server not found' }, { status: 404 })
  }

  try {
    const server = await getServerDetail(uuid)
    return NextResponse.json({ server })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Failed to load server' },
      { status: 502 },
    )
  }
}

// PATCH — rename: { title: string }
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; uuid: string }> },
) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug, uuid } = await params
  const { org, error } = await resolveOrgAndAuthorize(orgSlug, session.user.id, true)
  if (error) return error

  if (!(await assertOwnsServer(org!.id, uuid))) {
    return NextResponse.json({ error: 'Server not found' }, { status: 404 })
  }

  let body: { title?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title) return NextResponse.json({ error: 'Title is required' }, { status: 400 })

  try {
    const server = await renameServer(uuid, title)
    await syncServerCache([server])
    return NextResponse.json({ server })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Rename failed' },
      { status: 502 },
    )
  }
}

// DELETE — stop (if needed), delete the VM with its storage, remove the row. Billing stops at once.
// 200 when it is gone, 202 when the VM is still stopping (the reconciler finishes it).
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; uuid: string }> },
) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug, uuid } = await params
  const { org, error } = await resolveOrgAndAuthorize(orgSlug, session.user.id, true)
  if (error) return error

  const row = await getServerRow(uuid)
  if (!row || row.org_id !== org!.id || !row.upcloud_uuid) {
    return NextResponse.json({ error: 'Server not found' }, { status: 404 })
  }

  try {
    const result = await deleteServerNow({ id: row.id, upcloudUuid: row.upcloud_uuid })
    if (result === 'deleting') return NextResponse.json({ status: 'deleting' }, { status: 202 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[servers] delete failed', uuid, e)
    return NextResponse.json(
      { error: "Couldn't delete the server just now. Try again in a minute." },
      { status: 500 },
    )
  }
}
