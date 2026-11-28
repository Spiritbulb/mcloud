// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/page.tsx
// One server at a glance: what it is made of, how it is doing, what is running, how to connect.
import Link from 'next/link'
import { AttentionList } from '@mcloud/ui/kit/attention-list'
import { Status } from '@mcloud/ui/kit/badge'
import { buttonClass } from '@mcloud/ui/kit/button'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Notice } from '@mcloud/ui/kit/notice'
import { Panel } from '@mcloud/ui/kit/panel'
import { Sparkline } from '@mcloud/ui/kit/sparkline'
import { Stat, StatStrip } from '@mcloud/ui/kit/stat-strip'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { CopyableText } from '@/components/copy'
import { loadServerPanel } from '@/lib/server-panel-page'
import { attentionItems, containerStateLabel, containerTone, formatBytes, formatPorts, percentOf } from '@/lib/server-agent/agent-logic'
import { AgentError } from '@/lib/server-agent/types'
import { sshCommand } from '../new/new-server-logic'

function messageOf(reason: unknown): string {
    return reason instanceof AgentError ? reason.message : "Couldn't reach this server's agent."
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
    const { server, api, ip, basePath, panelEnabled, now } = await loadServerPanel(orgSlug, uuid)
    if (!server) return null // the layout is already showing why

    const [health, stats, containers, domains] = api
        ? await Promise.allSettled([api.health(), api.stats(), api.listContainers(), api.listDomains()])
        : []
    const failure = [health, stats, containers, domains].find((r) => r?.status === 'rejected')
    const agentError = failure?.status === 'rejected' ? messageOf(failure.reason) : null
    const value = <T,>(r: PromiseSettledResult<T> | undefined): T | null => (r?.status === 'fulfilled' ? r.value : null)
    const h = value(health)
    const s = value(stats)
    const c = value(containers)
    const d = value(domains)

    const attention = api && !agentError
        ? attentionItems({ health: h, containers: c ?? [], domains: d ?? [], now, basePath })
        : []

    return (
        <div className="space-y-6">
            {panelEnabled && server.state !== 'started' && (
                <Notice tone="info">Live details appear here once the server is running.</Notice>
            )}
            {agentError && <Notice tone="error">{agentError}</Notice>}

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

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
                {panelEnabled && c && (
                    <Panel
                        title="Running now"
                        flush
                        action={<Link href={`${basePath}/apps`} className="text-primary hover:underline">Manage apps</Link>}
                    >
                        {c.length === 0 ? (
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

                <div className={`space-y-6 ${panelEnabled && c ? '' : 'lg:col-span-2 lg:max-w-xl'}`}>
                    <Panel title="Connect">
                        {ip ? (
                            <div className="space-y-3">
                                <CopyableText text={sshCommand(server.hostname, ip)} />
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
                            <Fact label="Plan"><span className="font-mono text-[13px]">{server.plan}</span></Fact>
                            <Fact label="Location">{server.zone}</Fact>
                            {h && <Fact label="Agent">{h.version}</Fact>}
                        </dl>
                    </Panel>
                </div>
            </div>
        </div>
    )
}
