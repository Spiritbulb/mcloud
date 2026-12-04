'use client'

import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { BrandLogo } from '@/components/brand-logo'
import { Badge, Status } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Field, FormActions, FormGrid, TextArea, TextInput } from '@mcloud/ui/kit/form'
import { Notice } from '@mcloud/ui/kit/notice'
import { Panel } from '@mcloud/ui/kit/panel'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { Tabs } from '@mcloud/ui/kit/tabs'
import { containerStateLabel, containerTone, formatBytes, formatPorts } from '@/lib/server-agent/agent-logic'
import type { AgentApp, AgentContainer, AppCategory } from '@/lib/server-agent/types'
import { containerAction, fetchContainerLogs, installApp, runContainer } from '../actions'
import { usePanelRunner } from '../use-panel-runner'

const CATEGORY_LABEL: Record<AppCategory, string> = { web: 'Web servers', database: 'Databases', app: 'Apps', tool: 'Tools' }

type LogsState = { name: string; lines: string[] | null; error: string | null }

/** Last lines of a container's output, in a modal. Owners and admins only: logs can hold secrets. */
function LogsDialog({ logs, onClose }: { logs: LogsState | null; onClose: () => void }) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const d = ref.current
        if (!d) return
        if (logs && !d.open) d.showModal()
        if (!logs && d.open) d.close()
    }, [logs])

    return (
        <dialog
            ref={ref}
            onClose={onClose}
            aria-labelledby="logs-title"
            className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
        >
            <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3">
                <h2 id="logs-title" className="font-sans text-[14px] font-medium">Logs: {logs?.name}</h2>
                <Button size="sm" onClick={onClose}>Close</Button>
            </div>
            <div className="max-h-[60vh] overflow-auto p-4">
                {logs?.error ? (
                    <Notice tone="error">{logs.error}</Notice>
                ) : logs?.lines === null ? (
                    <p className="flex items-center gap-2 text-[14px] text-muted-foreground"><Spinner size={14} /> Loading</p>
                ) : logs && logs.lines.length === 0 ? (
                    <p className="text-[14px] text-muted-foreground">Nothing has been logged yet.</p>
                ) : (
                    <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-foreground">{logs?.lines?.join('\n')}</pre>
                )}
            </div>
        </dialog>
    )
}

const EMPTY_FORM = { image: '', name: '', containerPort: '', hostPort: '', envText: '' }

export default function AppsView({
    orgSlug,
    uuid,
    canManage,
    containers,
    apps,
}: {
    orgSlug: string
    uuid: string
    canManage: boolean
    containers: AgentContainer[]
    /** Null when this agent has no catalogue; the install section is then hidden. */
    apps: AgentApp[] | null
}) {
    const { busyKey, error, setError, run } = usePanelRunner()
    const [logs, setLogs] = useState<LogsState | null>(null)
    const [removing, setRemoving] = useState<string | null>(null)
    const [category, setCategory] = useState<'all' | AppCategory>('all')
    const [form, setForm] = useState(EMPTY_FORM)
    const [message, setMessage] = useState<string | null>(null)

    const busy = busyKey !== null
    const categories = Array.from(new Set((apps ?? []).map((a) => a.category)))
    const shown = !apps ? [] : category === 'all' ? apps : apps.filter((a) => a.category === category)

    async function openLogs(name: string) {
        setLogs({ name, lines: null, error: null })
        const r = await fetchContainerLogs(orgSlug, uuid, name).catch(() => null)
        setLogs({ name, lines: r?.ok ? r.data : [], error: r === null ? 'Could not load the logs.' : r.ok ? null : r.error })
    }

    async function act(name: string, action: string) {
        setMessage(null)
        await run(`${action}:${name}`, () => containerAction(orgSlug, uuid, name, action))
    }

    async function confirmRemove() {
        if (!removing) return
        const r = await run(`remove:${removing}`, () => containerAction(orgSlug, uuid, removing, 'remove'))
        setRemoving(null)
        if (r.ok) setMessage(`Removed ${removing}.`)
    }

    async function install(app: AgentApp) {
        setMessage(null)
        const r = await run(`install:${app.id}`, () => installApp(orgSlug, uuid, app.id))
        if (r.ok) setMessage(`${app.name} is installed and running as ${r.data.name}.`)
    }

    async function submitRun(e: React.FormEvent) {
        e.preventDefault()
        setMessage(null)
        const r = await run('run', () => runContainer(orgSlug, uuid, form))
        if (r.ok) {
            setMessage(`Started ${r.data.name}.`)
            setForm(EMPTY_FORM)
        }
    }

    return (
        <div className="space-y-6">
            {error && <Notice tone="error">{error}</Notice>}
            {message && !error && <Notice tone="info">{message}</Notice>}

            <Panel title="Installed" description={`${containers.length} ${containers.length === 1 ? 'container' : 'containers'}, ${containers.filter((c) => c.state === 'running').length} running`} flush>
                {containers.length === 0 ? (
                    <EmptyState icon="deployed_code" title="Nothing is running yet" description="Install an app below, or run any Docker image." />
                ) : (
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
                                return (
                                    <Tr key={c.id}>
                                        <Td>
                                            <span className="flex items-center gap-3">
                                                <BrandLogo id={c.app ?? 'docker'} name={c.app ?? 'Docker'} size={32} />
                                                <span className="min-w-0">
                                                    <span className="block font-medium">{c.name}</span>
                                                    <span className="block truncate font-mono text-[12px] text-muted-foreground">{c.image}</span>
                                                </span>
                                            </span>
                                        </Td>
                                        <Td label="State"><Status tone={containerTone(c.state)}>{containerStateLabel(c.state)}</Status></Td>
                                        <Td label="Ports" muted><span className="font-mono text-[13px]">{formatPorts(c.ports)}</span></Td>
                                        <Td label="CPU" align="right" muted>{up ? `${Math.round(c.cpuPercent)}%` : '—'}</Td>
                                        <Td label="Memory" align="right" muted>{up ? formatBytes(c.memoryBytes) : '—'}</Td>
                                        {canManage && (
                                            <Td align="right">
                                                <div className="flex flex-wrap justify-end gap-1.5 max-md:justify-start max-md:pt-1">
                                                    {/* The agent refuses a protected container's logs: they can hold secrets. */}
                                                    {!c.protected && <Button size="sm" onClick={() => openLogs(c.name)} disabled={busy}>Logs</Button>}
                                                    {c.protected ? (
                                                        <span title="Keeps the server running" className="inline-flex items-center px-1.5 text-muted-foreground">
                                                            <Lock size={14} aria-label="Keeps the server running" role="img" />
                                                        </span>
                                                    ) : up ? (
                                                        <>
                                                            <Button size="sm" onClick={() => act(c.name, 'restart')} disabled={busy}>
                                                                {busyKey === `restart:${c.name}` && <Spinner size={12} />}Restart
                                                            </Button>
                                                            <Button size="sm" onClick={() => act(c.name, 'stop')} disabled={busy}>
                                                                {busyKey === `stop:${c.name}` && <Spinner size={12} />}Stop
                                                            </Button>
                                                        </>
                                                    ) : (
                                                        <Button size="sm" onClick={() => act(c.name, 'start')} disabled={busy}>
                                                            {busyKey === `start:${c.name}` && <Spinner size={12} />}Start
                                                        </Button>
                                                    )}
                                                    {!c.protected && <Button size="sm" variant="danger" onClick={() => setRemoving(c.name)} disabled={busy}>Remove</Button>}
                                                </div>
                                            </Td>
                                        )}
                                    </Tr>
                                )
                            })}
                        </tbody>
                    </Table>
                )}
            </Panel>

            {apps && (
            <section aria-label="Install software" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <h2 className="font-sans text-[16px] font-semibold text-foreground">Install software</h2>
                    {categories.length > 1 && (
                        <Tabs
                            label="Software categories"
                            value={category}
                            onChange={(id) => setCategory(id as 'all' | AppCategory)}
                            items={[{ id: 'all', label: 'All' }, ...categories.map((c) => ({ id: c, label: CATEGORY_LABEL[c] }))]}
                        />
                    )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {shown.map((a) => (
                        <div key={a.id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                            <div className="flex items-center gap-3">
                                <BrandLogo id={a.id} name={a.name} />
                                <div className="min-w-0">
                                    <p className="font-medium text-foreground">{a.name}</p>
                                    <p className="text-[12px] text-muted-foreground">{CATEGORY_LABEL[a.category]}</p>
                                </div>
                                {a.installed && <span className="ml-auto"><Badge tone="success">Installed</Badge></span>}
                            </div>
                            <p className="flex-1 text-[13px] text-muted-foreground">{a.description}</p>
                            {canManage && !a.installed && (
                                <>
                                    <Button onClick={() => install(a)} disabled={busy}>
                                        {busyKey === `install:${a.id}` ? <><Spinner size={13} /> Installing</> : 'Install'}
                                    </Button>
                                    {busyKey === `install:${a.id}` && (
                                        <p className="text-[12px] text-muted-foreground">Downloading the image. This can take a minute.</p>
                                    )}
                                </>
                            )}
                        </div>
                    ))}
                </div>
            </section>
            )}

            {canManage && (
                <form onSubmit={submitRun}>
                    <Panel
                        title="Run any Docker image"
                        description="Name an image from Docker Hub or another registry. Publish a port if people should reach it."
                        footer={
                            <FormActions>
                                <Button type="submit" variant="primary" disabled={busy || !form.image.trim()}>
                                    {busyKey === 'run' && <Spinner size={13} />}
                                    Run image
                                </Button>
                            </FormActions>
                        }
                    >
                        <FormGrid>
                            <Field label="Image" hint="For example nginx:alpine or ghcr.io/owner/app:1.2">
                                <TextInput value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} className="font-mono" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                            </Field>
                            <Field label="Name (optional)" hint="Used in logs and for domains. We pick one if you leave it empty.">
                                <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                            </Field>
                            <Field label="Port the app listens on (optional)">
                                <TextInput inputMode="numeric" value={form.containerPort} onChange={(e) => setForm({ ...form, containerPort: e.target.value })} />
                            </Field>
                            <Field label="Port to open on the server (optional)" hint="Defaults to the same number. 22, 80, 443 and 7443 are taken by the server itself.">
                                <TextInput inputMode="numeric" value={form.hostPort} onChange={(e) => setForm({ ...form, hostPort: e.target.value })} />
                            </Field>
                            <Field label="Environment variables (optional)" hint="One NAME=value per line." className="sm:col-span-2">
                                <TextArea rows={4} value={form.envText} onChange={(e) => setForm({ ...form, envText: e.target.value })} className="font-mono" spellCheck={false} />
                            </Field>
                        </FormGrid>
                    </Panel>
                </form>
            )}

            {canManage && (
                <>
                    <LogsDialog logs={logs} onClose={() => setLogs(null)} />
                    <ConfirmDialog
                        open={removing !== null}
                        title={`Remove ${removing ?? ''}?`}
                        description="This removes the container. Data an app keeps in its own storage on the server stays, but anything written inside the container itself is lost."
                        confirmLabel="Remove"
                        busy={busyKey?.startsWith('remove:')}
                        onConfirm={confirmRemove}
                        onCancel={() => { setRemoving(null); setError(null) }}
                    />
                </>
            )}
        </div>
    )
}
