// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/backups/page.tsx
// Daily backups of the whole disk, and restoring one. Sample until backups are wired to UpCloud
// (panel-gate.ts).
import { notFound } from 'next/navigation'
import { Badge, Status } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { loadServerPanel } from '@/lib/server-panel-page'
import { sampleBackups } from '@/lib/server-samples'
import { formatBytes } from '@/lib/server-agent/agent-logic'
import { timeAgo } from '@/lib/server-billing-logic'
import SampleNotice from '../sample-notice'

export default async function ServerBackupsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, sources, now, ctx } = await loadServerPanel(orgSlug, uuid)
    if (!sources.backups) notFound()
    if (!server) return null // the layout is already showing why
    const sample = sources.backups === 'sample'
    const { schedule, backups } = sampleBackups(uuid, now)
    const day = (at: number) =>
        new Date(at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

    return (
        <div className="space-y-6">
            <PageHeader
                title="Backups"
                description="Copies of the whole disk. Restoring one puts the server back exactly as it was then."
                actions={ctx.canManage && <Button variant="primary" disabled={sample}>Back up now</Button>}
            />
            {sample && <SampleNotice what="Backups" />}

            <Panel title="Schedule">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="text-[14px]">
                        <p className="text-foreground">Every day at {String(schedule.hourEat).padStart(2, '0')}:00, East Africa Time</p>
                        <p className="text-[13px] text-muted-foreground">The last {schedule.keep} are kept. Older ones are deleted for you.</p>
                    </div>
                    <Status tone="success">On</Status>
                </div>
            </Panel>

            <Panel title="Backups" flush>
                <Table>
                    <thead>
                        <tr>
                            <Th>Taken</Th>
                            <Th>Size</Th>
                            <Th>Kind</Th>
                            {ctx.canManage && <Th align="right">Actions</Th>}
                        </tr>
                    </thead>
                    <tbody>
                        {backups.map((b) => (
                            <Tr key={b.id}>
                                <Td>
                                    <span className="font-medium">{day(b.takenAt)}</span>
                                    <span className="block text-[12px] text-muted-foreground">{timeAgo(new Date(b.takenAt).toISOString(), now)}</span>
                                </Td>
                                <Td label="Size" muted>{formatBytes(b.sizeBytes)}</Td>
                                <Td label="Kind"><Badge>{b.kind === 'daily' ? 'Daily' : 'Manual'}</Badge></Td>
                                {ctx.canManage && (
                                    <Td align="right">
                                        <Button size="sm" disabled={sample}>Restore</Button>
                                    </Td>
                                )}
                            </Tr>
                        ))}
                    </tbody>
                </Table>
            </Panel>
        </div>
    )
}
