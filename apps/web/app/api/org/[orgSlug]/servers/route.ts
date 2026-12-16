// @route-kind: member
// apps/web/app/api/org/[orgSlug]/servers/route.ts
// GET  -> list this org's servers (DB mapping + live UpCloud state)
// POST -> provision a new server for this org (owner/admin only; 403 while MCLOUD_CLOUD_SERVERS is not on)
import { NextResponse, type NextRequest } from 'next/server'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { attachUpcloudUuid, createIntentRow, getOrgRole, listOrgServerUuids, removeServerRow, syncServerCache } from '@/lib/servers-db'
import { provisionServer, ProvisionError } from '@/lib/server-lifecycle'
import { listServers, createServer, listTemplates } from '@/lib/upcloud'
import { agentInstallConfig, agentUserData, AGENT_RELEASE, isAgentTemplate, isPreparedTemplate } from '@/lib/server-agent/agent-cloud-init'
import { hashEnrolToken, newEnrolToken } from '@/lib/server-agent/enrolment-logic'
import { createEnrolment } from '@/lib/server-agent/enrolment-db'
import { isReverbUpcloud, reverbOrgAllowed } from '@/lib/reverb-mode'
import { CLOUD_SERVERS_PAUSED, cloudServersEnabled } from '@/lib/cloud-servers'
import { canAffordHourlyRate, hourlyRateCentsForMonthlyKes, seedServerBilling, adjustWallet, centsToKes } from '@/lib/wallet'

async function resolveOrg(orgSlug: string) {
  const supabase = await createClient()
  const { data } = await supabase.from('orgs').select('id').eq('slug', orgSlug).single()
  return data
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug } = await params
  const org = await resolveOrg(orgSlug)
  if (!org) return NextResponse.json({ error: 'Org not found' }, { status: 404 })

  const role = await getOrgRole(org.id, session.user.id)
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

   try {
    const uuids = await listOrgServerUuids(org.id)
    if (uuids.length === 0) return NextResponse.json({ servers: [] })

    const all = await listServers()
    const owned = all.filter((s) => uuids.includes(s.uuid))
    await syncServerCache(owned)
    return NextResponse.json({ servers: owned })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Failed to load servers' },
      { status: 502 },
    )
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const session = await getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { orgSlug } = await params
  const org = await resolveOrg(orgSlug)
  if (!org) return NextResponse.json({ error: 'Org not found' }, { status: 404 })

  const role = await getOrgRole(org.id, session.user.id)
  if (role !== 'owner' && role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (!cloudServersEnabled()) {
    return NextResponse.json({ error: CLOUD_SERVERS_PAUSED, code: 'cloud_servers_paused' }, { status: 403 })
  }

  let body: {
    title?: unknown
    hostname?: unknown
    zone?: unknown
    plan?: unknown
    templateUuid?: unknown
    storageSize?: unknown
    sshKeys?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const hostname = typeof body.hostname === 'string' ? body.hostname.trim() : ''
  const zone = typeof body.zone === 'string' ? body.zone : ''
  const plan = typeof body.plan === 'string' ? body.plan : ''
  const templateUuid = typeof body.templateUuid === 'string' ? body.templateUuid : ''
  const storageSize = typeof body.storageSize === 'number' ? body.storageSize : NaN

  if (!title || !hostname || !zone || !plan || !templateUuid) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }
  if (!Number.isFinite(storageSize) || storageSize < 10 || storageSize > 1024) {
    return NextResponse.json({ error: 'Storage size must be between 10 and 1024 GB' }, { status: 400 })
  }

  // Reverb test mode (next dev / staging only): servers are LXD VMs on
  // reverb, limited to test orgs and never billed.
  let reverb: boolean
  try {
    reverb = isReverbUpcloud()
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'UpCloud misconfigured' }, { status: 500 })
  }
  if (reverb && !reverbOrgAllowed(orgSlug)) {
    return NextResponse.json({ error: 'Reverb test servers can only be created in a test org' }, { status: 403 })
  }

  // ── Credits gate ──────────────────────────────────────────────────────
  // Uses the same KES pricing route the form displays prices from, so the
  // hourly rate charged always matches what the user was shown.
  let hourlyRateCents = 0
  if (!reverb) {
    const kesPriceRes = await fetch(new URL('/api/upcloud/plans/kes', req.url).toString(), {
      headers: { cookie: req.headers.get('cookie') ?? '' },
    })
    const { prices: kesPrices } = (await kesPriceRes.json()) as { prices: Record<string, number> }
    const monthlyKesPrice = kesPrices[plan]

    if (!monthlyKesPrice) {
      return NextResponse.json({ error: 'No pricing configured for this plan' }, { status: 400 })
    }

    hourlyRateCents = hourlyRateCentsForMonthlyKes(monthlyKesPrice)
    const { ok: canAfford, balanceCents } = await canAffordHourlyRate(org.id, hourlyRateCents)

    if (!canAfford) {
      return NextResponse.json(
        {
          error: `Insufficient credits. This plan costs KSh ${centsToKes(hourlyRateCents).toFixed(2)}/hour and your balance is KSh ${centsToKes(balanceCents).toFixed(2)}. Top up to continue.`,
          code: 'INSUFFICIENT_CREDITS',
          hourlyRateCents,
          balanceCents,
        },
        { status: 402 },
      )
    }
  }

  // Panel agent: installed through cloud-init on Ubuntu/Debian when switched on. Any problem here
  // skips the install; the server is still created and just shows "panel isn't available".
  let agentUserDataFor: ((token: string) => string) | null = null
  const install = agentInstallConfig(process.env)
  if (install) {
    try {
      const template = (await listTemplates()).find((t) => t.uuid === templateUuid)
      if (template && isAgentTemplate(template.title)) {
        const prepared = isPreparedTemplate(templateUuid, process.env)
        agentUserDataFor = (token) => agentUserData({ platformUrl: install.platformUrl, token, release: AGENT_RELEASE, prepared })
      } else {
        console.warn('[servers] panel agent skipped: template not found or not Ubuntu/Debian')
      }
    } catch {
      console.warn('[servers] panel agent skipped: template lookup failed')
    }
  }

  // The row (and the agent's token) are recorded before the VM exists, and the VM carries the
  // row's id as a label, so a VM is never lost even if a later step fails (server-lifecycle.ts).
  try {
    const { server, privateKey } = await provisionServer(
      {
        createIntentRow,
        newToken: newEnrolToken,
        hashToken: hashEnrolToken,
        createEnrolment: (serverId, tokenHash, expiresAt) => createEnrolment(serverId, tokenHash, expiresAt),
        createServer,
        attachUpcloudUuid,
        seedBilling: async (serverId, cents) => {
          await seedServerBilling({ serverId, orgId: org.id, hourlyRateCents: cents })
          // Charge the first hour up front so a server can't be created and deleted to dodge
          // billing before the first cron tick.
          await adjustWallet({ orgId: org.id, amountCents: -cents, kind: 'hourly_charge', serverId, metadata: { firstHour: true } })
        },
        removeRow: removeServerRow,
        log: (m) => console.error(m),
      },
      {
        orgId: org.id,
        createdBy: session.user.id,
        backend: reverb ? 'reverb' : 'upcloud',
        server: { title, hostname, zone, plan, templateUuid, storageSize },
        agentUserData: agentUserDataFor,
        billing: reverb ? null : { hourlyRateCents },
      },
    )
    // privateKey is returned to the client exactly once and never stored.
    return NextResponse.json({ server, privateKey }, { status: 201 })
  } catch (e) {
    if (e instanceof ProvisionError) return NextResponse.json({ error: e.message }, { status: e.status })
    return NextResponse.json({ error: 'Failed to create server' }, { status: 500 })
  }
}