// @route-kind: cron
// Every 5 minutes (GitHub Actions, servers-reconcile.yml): finish deletes, attach VMs whose create
// was interrupted, mark vanished servers gone, retry billing seeds. Acts only on this deployment's
// backend (lib/server-reconcile.ts). Bearer SERVERS_CRON_SECRET.
import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { reconcileServers } from '@/lib/server-reconcile'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

function authorised(req: NextRequest): boolean {
  const secret = process.env.SERVERS_CRON_SECRET
  if (!secret) return false
  const got = Buffer.from(req.headers.get('authorization') ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  return got.length === want.length && timingSafeEqual(got, want)
}

export async function POST(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await reconcileServers())
  } catch (e) {
    console.error('[reconcile] could not run', e)
    return NextResponse.json({ error: 'reconcile failed' }, { status: 500 })
  }
}
