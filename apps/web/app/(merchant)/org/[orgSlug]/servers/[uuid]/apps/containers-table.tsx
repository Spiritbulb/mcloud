'use client'
// The server's containers with their actions. A row with an action on its way says so in place of
// its state ("Stopping…" with a spinner), dims its usage and locks its own buttons, from the press
// until the fresh list is on screen; a row being removed fades. Holds no state of its own, so the
// dev preview (/dev-ui/server-apps) can show every in-between state with sample data.
import { Lock } from 'lucide-react'
import { BrandLogo } from '@/components/brand-logo'
import { Status } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { ROW_CLASS, Table, Td, Th } from '@mcloud/ui/kit/table'
import { containerStateLabel, containerTone, formatBytes, formatPorts } from '@/lib/server-agent/agent-logic'
import { pendingLabel, type ShownContainer } from '@/lib/server-agent/pending-logic'
import type { ContainerAction } from '@/lib/server-agent/types'

export default function ContainersTable({
    containers,
    canManage,
    busy,
    onLogs,
    onAction,
    onRemove,
}: {
    containers: ShownContainer[]
    canManage: boolean
    /** Some action is on its way: every control waits, so two changes never cross. */
    busy: boolean
    onLogs: (name: string) => void
    onAction: (name: string, action: Exclude<ContainerAction, 'remove'>) => void
    onRemove: (name: string) => void
}) {
    return (
        <Table busy={busy}>
            <thead>
                <tr>
                    <Th>Name</Th>
                    <Th>State</Th>
                    <Th>Ports</Th>
                    <Th align="right">CPU</Th>
                    <Th align="right">Memory</Th>
                    {canManage && <Th align="right">Actions</Th>}
                </tr>
            </thead>
            <tbody>
                {containers.map((c) => {
                    const up = c.state === 'running' || c.state === 'restarting'
                    const pending = c.pending
                    const off = busy || pending !== undefined
                    return (
                        <tr
                            key={c.id}
                            aria-busy={pending ? true : undefined}
                            className={`${ROW_CLASS} transition-opacity ${pending === 'remove' ? 'opacity-50' : ''}`}
                        >
                            <Td>
                                <span className="flex items-center gap-3">
                                    <BrandLogo id={c.app ?? 'docker'} name={c.app ?? 'Docker'} size={32} />
                                    <span className="min-w-0">
                                        <span className="block font-medium">{c.name}</span>
                                        <span className="block truncate font-mono text-[12px] text-muted-foreground">{c.image}</span>
                                    </span>
                                </span>
                            </Td>
                            <Td label="State">
                                {pending ? (
                                    <span role="status" className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-foreground">
                                        <Spinner size={11} className="text-muted-foreground" />
                                        {pendingLabel(pending)}
                                    </span>
                                ) : (
                                    <Status tone={containerTone(c.state)}>{containerStateLabel(c.state)}</Status>
                                )}
                            </Td>
                            <Td label="Ports" muted><span className="font-mono text-[13px]">{formatPorts(c.ports)}</span></Td>
                            <Td label="CPU" align="right" muted>
                                <span className={pending ? 'opacity-50' : undefined}>{up ? `${Math.round(c.cpuPercent)}%` : '—'}</span>
                            </Td>
                            <Td label="Memory" align="right" muted>
                                <span className={pending ? 'opacity-50' : undefined}>{up ? formatBytes(c.memoryBytes) : '—'}</span>
                            </Td>
                            {canManage && (
                                <Td align="right">
                                    <div className="flex flex-wrap justify-end gap-1.5 max-md:justify-start max-md:pt-1">
                                        {/* The agent refuses a protected container's logs: they can hold secrets. */}
                                        {!c.protected && <Button size="sm" onClick={() => onLogs(c.name)} disabled={off}>Logs</Button>}
                                        {c.protected ? (
                                            <span title="Keeps the server running" className="inline-flex items-center px-1.5 text-muted-foreground">
                                                <Lock size={14} aria-label="Keeps the server running" role="img" />
                                            </span>
                                        ) : up ? (
                                            <>
                                                <Button size="sm" onClick={() => onAction(c.name, 'restart')} disabled={off}>Restart</Button>
                                                <Button size="sm" onClick={() => onAction(c.name, 'stop')} disabled={off}>Stop</Button>
                                            </>
                                        ) : (
                                            <Button size="sm" onClick={() => onAction(c.name, 'start')} disabled={off}>Start</Button>
                                        )}
                                        {!c.protected && <Button size="sm" variant="danger" onClick={() => onRemove(c.name)} disabled={off}>Remove</Button>}
                                    </div>
                                </Td>
                            )}
                        </tr>
                    )
                })}
            </tbody>
        </Table>
    )
}
