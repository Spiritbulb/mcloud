// @route-kind: member
// apps/web/app/api/org/[orgSlug]/wallet/topup/[topupId]/route.ts
// GET -> where one of the org's top-ups stands: pending, success, failed, cancelled or expired.
// Billing polls it after an M-PESA prompt so a cancelled or failed prompt is said at once,
// rather than after the balance poll gives up. Reads our row only (the PalPluss webhook keeps it
// current); it never calls PalPluss.
import { NextResponse, type NextRequest } from 'next/server'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { getOrgRole } from '@/lib/servers-db'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: NextRequest, { params }: { params: Promise<{ orgSlug: string; topupId: string }> }) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug, topupId } = await params
  if (!UUID_RE.test(topupId)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const supabase = await createClient()
  const { data: org } = await supabase.from('orgs').select('id').eq('slug', orgSlug).single()
  if (!org) return NextResponse.json({ error: 'Org not found' }, { status: 404 })

  const role = await getOrgRole(org.id, session.user.id)
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Scoped to the org, so a top-up id from another org reads as not found.
  const { data: topup } = await supabase
    .from('wallet_topups')
    .select('status')
    .eq('id', topupId)
    .eq('org_id', org.id)
    .maybeSingle()
  if (!topup) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return NextResponse.json({ status: topup.status })
}
