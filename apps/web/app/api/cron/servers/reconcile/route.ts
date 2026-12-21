// @route-kind: cron
// Every 5 minutes (GitHub Actions, servers-reconcile.yml): finish deletes, attach VMs whose create
// was interrupted, mark vanished servers gone, retry billing seeds, and refresh every server's cached
// state (billing charges only servers cached as started). Acts only on this deployment's
// backend (lib/server-reconcile.ts). Bearer SERVERS_CRON_SECRET.
import { NextResponse, type NextRequest } from 'next/server'
import { bearerMatches } from '@/lib/cron-auth'
import { reconcileServers } from '@/lib/server-reconcile'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.SERVERS_CRON_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await reconcileServers())
  } catch (e) {
    console.error('[reconcile] could not run', e)
    return NextResponse.json({ error: 'reconcile failed' }, { status: 500 })
  }
}
