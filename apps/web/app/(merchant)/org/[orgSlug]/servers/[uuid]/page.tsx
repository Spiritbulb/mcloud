// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/page.tsx
// One server at a glance: what it is made of, how it is doing, what is running, how to connect.
import Link from 'next/link'
import { AttentionList } from '@mcloud/ui/kit/attention-list'
import { Status } from '@mcloud/ui/kit/badge'
import { buttonClass } from '@mcloud/ui/kit/button'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Sparkline } from '@mcloud/ui/kit/sparkline'
import { Stat, StatStrip } from '@mcloud/ui/kit/stat-strip'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { CopyableText } from '@/components/copy'
import InstallingAgent from './installing-agent'
import ReinstallAgent from './reinstall-agent'
import UpdateAgent from './update-agent'
import { AGENT_RELEASE } from '@/lib/server-agent/agent-cloud-init'
import { canUpdateFromPanel } from '@/lib/server-agent/update-logic'
import { loadServerPanel } from '@/lib/server-panel-page'
import { attentionItems, containerStateLabel, containerTone, formatBytes, formatPorts, percentOf } from '@/lib/server-agent/agent-logic'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { AgentError } from '@/lib/server-agent/types'
import { sshCommand, ZONE_META } from '@/lib/new-server-logic'
import { isReverbUpcloud } from '@/lib/upcloud'
import { formatKes, formatWalletHours, serverBillingSummary, timeAgo, type ServerBillingSummary } from '@/lib/server-billing-logic'
import { getServerBilling, getWalletBalanceCents } from '@/lib/wallet'

function messageOf(reason: unknown): string {
    return reason instanceof AgentError ? reason.message : "Couldn't reach this server's agent."
}

type Billing = { status: 'ok'; summary: ServerBillingSummary } | { status: 'none' } | { status: 'error' }

/** Rate and wallet: owners and admins only, the same as money on the org overview. Never fails the page. */
async function loadBilling(orgId: string, uuid: string): Promise<Billing> {
    try {
        const [row, balanceCents] = await Promise.all([getServerBilling(orgId, uuid), getWalletBalanceCents(orgId)])
        return row ? { status: 'ok', summary: serverBillingSummary(row, balanceCents) } : { status: 'none' }
    } catch (err) {
        console.error('[server overview] loading billing failed', err)
        return { status: 'error' }
    }
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 py-1.5 text-[14px]">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 truncate text-right text-foreground">{children}</dd>
        </div>
    )
}

export default async function ServerOverviewPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, kind, api, ip, basePath, panelState, panelEnabled, showPanelUnavailable, health: h, agentError: healthError, liveness, livenessNote, now, ctx } = await loadServerPanel(orgSlug, uuid)
    if (!server) return null // the layout is already showing why
    // An own server is a machine the person already runs: not billed, not in an UpCloud zone.
    const own = kind === 'own'
    // Reverb test VMs (docs/environment.md) are never billed and have private addresses, so ssh
    // goes through the reverb host.
    const reverb = isReverbUpcloud()
    const sshJump = reverb ? process.env.REVERB_UPCLOUD_SSH_JUMP?.trim() || 'bentley@reverb' : undefined

    const [[stats, containers, domains] = [], billing] = await Promise.all([
        api
            ? Promise.allSettled([
                hasFeature(h, 'stats') ? api.stats() : Promise.resolve(null),
                hasFeature(h, 'containers') ? api.listContainers() : Promise.resolve(null),
                hasFeature(h, 'domains') ? api.listDomains() : Promise.resolve(null),
            ])
            : Promise.resolve([]),
        ctx.canManage && !own ? loadBilling(ctx.org.id, uuid) : Promise.resolve(null),
    ])
    const failure = [stats, containers, domains].find((r) => r?.status === 'rejected')
    const agentError = healthError ?? (failure?.status === 'rejected' ? messageOf(failure.reason) : null)
    const value = <T,>(r: PromiseSettledResult<T> | undefined): T | null => (r?.status === 'fulfilled' ? r.value : null)
    const s = value(stats)
    const c = value(containers)
    const d = value(domains)

    const attention = api && !agentError
        ? attentionItems({ health: h, containers: c ?? [], domains: d ?? [], now, basePath })
        : []

    const zone = own ? undefined : ZONE_META[server.zone]
    const location = own ? 'Own server' : zone ? `${zone.city}, ${zone.country}` : server.zone
    // An own server's agent may not have reported its size yet (or be too old to).
    const knownSize = server.core_number !== '0'
    // While the agent installs, the page keeps its usual shape with empty values until it enrols.
    const installing = panelState === 'installing'
    const showRunning = (panelEnabled && c) || installing

    return (
        <div className="space-y-6">
            <PageHeader
                title={server.title}
                description={
                    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{location}</span>
                        {knownSize && <span>{server.core_number} vCPU, {Math.round(Number(server.memory_amount) / 1024)} GB RAM</span>}
                        {ip && <span className="font-mono text-[13px]">{ip}</span>}
                    </span>
                }
            />
            {panelEnabled && !own && server.state !== 'started' && (
                <Notice tone="info">Live details appear here once the server is running.</Notice>
            )}
            {agentError && <Notice tone="error">{livenessNote ?? agentError}</Notice>}
            {installing && <InstallingAgent />}
            {showPanelUnavailable && (
                <p className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-[13px] text-muted-foreground">
                    The panel isn&apos;t available for this server
                </p>
            )}
            {ctx.canManage && (own || server.state === 'started') && (liveness === 'silent' || liveness === 'unreachable' || showPanelUnavailable) && (
                <ReinstallAgent orgSlug={orgSlug} uuid={uuid} />
            )}

            {api && !agentError && (
                <AttentionList items={attention} clearMessage="Nothing needs your attention." />
            )}

            {s && (
                <StatStrip className="grid-cols-2 lg:grid-cols-4">
                    <Stat
                        label="CPU"
                        value={`${Math.round(s.cpu.percent)}%`}
                        hint={
                            <>
                                {s.cpu.cores} {s.cpu.cores === 1 ? 'core' : 'cores'}
                                <Sparkline values={s.history.cpu} label="CPU use over the last half hour" height={28} className="mt-1.5 text-primary" />
                            </>
                        }
                    />
                    <Stat
                        label="Memory"
                        value={formatBytes(s.memory.usedBytes)}
                        hint={
                            <>
                                of {formatBytes(s.memory.totalBytes)}
                                <Sparkline values={s.history.memory} label="Memory use over the last half hour" height={28} className="mt-1.5 text-primary" />
                            </>
                        }
                    />
                    <Stat label="Disk" value={formatBytes(s.disk.usedBytes)} hint={`of ${formatBytes(s.disk.totalBytes)} (${percentOf(s.disk.usedBytes, s.disk.totalBytes)}%)`} />
                    <Stat label="Traffic out" value={formatBytes(s.network.outBytesMonth)} hint="this month" />
                </StatStrip>
            )}
            {installing && (
                <StatStrip className="grid-cols-2 lg:grid-cols-4">
                    <Stat label="CPU" value="—" />
                    <Stat label="Memory" value="—" />
                    <Stat label="Disk" value="—" />
                    <Stat label="Traffic out" value="—" hint="this month" />
                </StatStrip>
            )}

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
                {showRunning && (
                    <Panel
                        title="Running now"
                        flush
                        action={c ? <Link href={`${basePath}/apps`} className="text-primary hover:underline">Manage apps</Link> : undefined}
                    >
                        {!c ? (
                            <EmptyState
                                icon="deployed_code"
                                title="Nothing to show yet"
                                description="Your apps appear here once the panel agent is installed."
                            />
                        ) : c.length === 0 ? (
                            <EmptyState
                                icon="deployed_code"
                                title="Nothing is running yet"
                                description="Install a database, a web server or any Docker image."
                                action={<Link href={`${basePath}/apps`} className={buttonClass('primary', 'sm')}>Browse apps</Link>}
                            />
                        ) : (
                            <Table>
                                <thead>
                                    <tr>
                                        <Th>Name</Th>
                                        <Th>Image</Th>
                                        <Th>Ports</Th>
                                        <Th>State</Th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {c.map((x) => (
                                        <Tr key={x.id}>
                                            <Td><span className="font-medium">{x.name}</span></Td>
                                            <Td label="Image" muted><span className="font-mono text-[13px]">{x.image}</span></Td>
                                            <Td label="Ports" muted><span className="font-mono text-[13px]">{formatPorts(x.ports)}</span></Td>
                                            <Td label="State"><Status tone={containerTone(x.state)}>{containerStateLabel(x.state)}</Status></Td>
                                        </Tr>
                                    ))}
                                </tbody>
                            </Table>
                        )}
                    </Panel>
                )}

                <div className={`space-y-6 ${showRunning ? '' : 'lg:col-span-2 lg:max-w-xl'}`}>
                    <Panel title="Connect">
                        {own ? (
                            <p className="text-[14px] text-muted-foreground">
                                {ip ? <>Connect the way you usually do. Its address is <span className="font-mono text-[13px]">{ip}</span>.</> : 'Connect the way you usually do.'}
                            </p>
                        ) : ip ? (
                            <div className="space-y-3">
                                <CopyableText text={sshCommand(server.hostname, ip, sshJump)} />
                                <p className="text-[13px] text-muted-foreground">
                                    Uses the key file you downloaded when you created the server. The IP address is {ip}.
                                </p>
                            </div>
                        ) : (
                            <p className="text-[14px] text-muted-foreground">The server has no public IP address yet. This usually takes a minute or two after it is created.</p>
                        )}
                    </Panel>
                    <Panel title="About this server">
                        <dl className="divide-y divide-border">
                            <Fact label="Hostname"><span className="font-mono text-[13px]">{server.hostname}</span></Fact>
                            {own ? (
                                h?.machine?.os && <Fact label="System">{h.machine.os}</Fact>
                            ) : (
                                <Fact label="Plan"><span className="font-mono text-[13px]">{server.plan}</span></Fact>
                            )}
                            <Fact label="Location">{own ? 'Own server' : server.zone}</Fact>
                            {h && (
                                <Fact label="Agent">
                                    {h.version}
                                    {canUpdateFromPanel(h, AGENT_RELEASE, ctx.canManage) && <UpdateAgent orgSlug={orgSlug} uuid={uuid} to={AGENT_RELEASE.version} />}
                                </Fact>
                            )}
                        </dl>
                    </Panel>
                    {billing && (
                        <Panel
                            title="Billing"
                            action={<Link href={`/org/${orgSlug}/billing`} className="text-primary hover:underline">Wallet</Link>}
                        >
                            {billing.status === 'ok' ? (
                                <dl className="divide-y divide-border">
                                    <Fact label="Rate">{formatKes(billing.summary.hourlyKes)} an hour</Fact>
                                    <Fact label="A month">{formatKes(billing.summary.monthlyKes)}</Fact>
                                    {billing.summary.suspended ? (
                                        <Fact label="Charging"><Status tone="warning">Suspended {timeAgo(billing.summary.since, now)}</Status></Fact>
                                    ) : (
                                        <Fact label="Last charged">{timeAgo(billing.summary.since, now)}</Fact>
                                    )}
                                    {billing.summary.walletHours !== null && (
                                        <Fact label="Wallet covers">{formatWalletHours(billing.summary.walletHours)} at this rate</Fact>
                                    )}
                                </dl>
                            ) : (
                                <p className="text-[14px] text-muted-foreground">
                                    {billing.status === 'none'
                                        ? reverb
                                            ? 'Test server on reverb. Not billed.'
                                            : 'This server has no billing record. It was likely created before hourly billing.'
                                        : "Couldn't load billing right now."}
                                </p>
                            )}
                        </Panel>
                    )}
                </div>
            </div>
        </div>
    )
}
