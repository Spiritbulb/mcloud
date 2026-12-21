// @route-kind: cron
// Charges this deployment's running cloud servers for the minutes since their last window
// (lib/server-billing.ts), every 10 minutes from the cron Worker (tools/cron-worker). It replaced the
// bill-servers Edge Function. Bearer SERVERS_CRON_SECRET, like the reconcile job.
import { NextResponse, type NextRequest } from 'next/server'
import { bearerMatches } from '@/lib/cron-auth'
import { billServers } from '@/lib/server-billing'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.SERVERS_CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    const { backend, results } = await billServers()
    const failed = results.filter((r) => r.error)
    if (failed.length) console.error('[bill-servers] failures', failed)
    return NextResponse.json({ backend, processed: results.length, failed: failed.length, results })
  } catch (e) {
    console.error('[bill-servers] could not run', e)
    return NextResponse.json({ error: 'billing failed' }, { status: 500 })
  }
}
