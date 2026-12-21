// apps/web/app/org/[orgSlug]/servers/servers-table.tsx
import Link from 'next/link'
import { Status } from '@mcloud/ui/kit/badge'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import type { ServerListRow } from '@/lib/server-cache-logic'
import { CopyableIp } from '@/components/copy'
import { STATE_TONE, stateLabel } from '@/lib/server-state'
import { ownStateLabel } from '@/lib/own-server-logic'

type ServerRow = ServerListRow

export default function ServersTable({
    orgSlug,
    servers,
}: {
    orgSlug: string
    servers: ServerRow[]
    canManage: boolean
}) {
    return (
        <Table>
            <thead>
                <tr>
                    <Th>Server</Th>
                    <Th>Zone</Th>
                    <Th>Plan</Th>
                    <Th>State</Th>
                    <Th>IP address</Th>
                </tr>
            </thead>
            <tbody>
                {servers.map((s) => {
                    const ip = s.ip
                    return (
                        <Tr key={s.uuid}>
                            <Td>
                                <Link href={`/org/${orgSlug}/servers/${s.uuid}`} className="font-medium hover:underline">
                                    {s.title}
                                </Link>
                            </Td>
                            <Td label="Zone" muted>{s.own ? 'Own server' : s.zone}</Td>
                            <Td label="Plan" muted>{s.own ? '—' : s.plan}</Td>
                            <Td label="State">
                                <Status tone={STATE_TONE[s.state] ?? 'neutral'}>{s.own ? ownStateLabel(s.state) : stateLabel(s.state)}</Status>
                            </Td>
                            <Td label="IP address">{ip ? <CopyableIp ip={ip} /> : '—'}</Td>
                        </Tr>
                    )
                })}
            </tbody>
        </Table>
    )
}
