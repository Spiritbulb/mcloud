'use client'

import { useMemo, useState } from 'react'
import { Status, type BadgeTone } from '@mcloud/ui/kit/badge'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Select, TextInput } from '@mcloud/ui/kit/form'
import { Panel } from '@mcloud/ui/kit/panel'
import type { SampleLog } from '@/lib/server-samples'

const SOURCES: { id: SampleLog['source'] | 'all'; label: string }[] = [
    { id: 'all', label: 'All sources' },
    { id: 'docker', label: 'Apps (Docker)' },
    { id: 'system', label: 'System' },
    { id: 'ssh', label: 'SSH logins' },
    { id: 'firewall', label: 'Firewall' },
    { id: 'agent', label: 'Panel agent' },
]
const LEVEL: Record<SampleLog['level'], { tone: BadgeTone; label: string }> = {
    info: { tone: 'neutral', label: 'Info' },
    warn: { tone: 'warning', label: 'Warning' },
    error: { tone: 'danger', label: 'Error' },
}

export default function LogsView({ logs }: { logs: SampleLog[] }) {
    const [source, setSource] = useState<string>('all')
    const [level, setLevel] = useState<string>('all')
    const [query, setQuery] = useState('')
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase()
        return logs.filter((l) =>
            (source === 'all' || l.source === source) &&
            (level === 'all' || (level === 'problems' ? l.level !== 'info' : l.level === level)) &&
            (!q || l.message.toLowerCase().includes(q)),
        )
    }, [logs, source, level, query])

    const time = (at: number) =>
        new Date(at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

    return (
        <Panel flush>
            <div className="flex flex-wrap gap-2 border-b border-border p-3">
                <TextInput placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 sm:max-w-xs" aria-label="Search log lines" />
                <Select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source" className="w-auto">
                    {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </Select>
                <Select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Level" className="w-auto">
                    <option value="all">Every level</option>
                    <option value="problems">Warnings and errors</option>
                    <option value="error">Errors only</option>
                </Select>
            </div>
            {shown.length === 0 ? (
                <EmptyState icon="search_off" title="No matching lines" description="Try another source or search." />
            ) : (
                <ol className="max-h-[60vh] overflow-y-auto font-mono text-[12.5px] leading-relaxed">
                    {shown.map((l, i) => (
                        <li key={`${l.at}-${i}`} className="flex flex-wrap items-baseline gap-x-3 border-b border-border/60 px-3 py-1.5 last:border-b-0 sm:flex-nowrap">
                            <span className="shrink-0 tabular-nums text-muted-foreground">{time(l.at)}</span>
                            <span className="w-16 shrink-0 text-muted-foreground">{l.source}</span>
                            {l.level !== 'info' && <span className="shrink-0 font-sans"><Status tone={LEVEL[l.level].tone}>{LEVEL[l.level].label}</Status></span>}
                            <span className="min-w-0 break-words text-foreground">{l.message}</span>
                        </li>
                    ))}
                </ol>
            )}
        </Panel>
    )
}
