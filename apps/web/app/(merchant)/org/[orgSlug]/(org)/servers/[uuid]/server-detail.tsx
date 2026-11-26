'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Status } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Field, TextInput } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { humanize } from '@mcloud/ui/kit/ui-logic'
import { cn } from '@mcloud/ui/utils'
import type { UpcloudServerDetail } from '@/lib/upcloud'
import { CopyableIp } from '@/components/copy'
import { STATE_TONE } from '../servers-table'
import { ZONE_META, formatMemory, publicIpv4, sshCommand } from '../new/new-server-logic'
import { POLL_MS, availableActions, stopThenDelete, type ServerState } from './server-detail-logic'
import 'flag-icons/css/flag-icons.min.css'

type Power = 'stop' | 'restart'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2 text-[14px] sm:grid-cols-[10rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-foreground">{children}</dd>
        </div>
    )
}

export default function ServerDetail({
    orgSlug,
    initial,
    canManage,
    sshJump,
    createdAt,
    createdBy,
    cost,
}: {
    orgSlug: string
    initial: UpcloudServerDetail
    canManage: boolean
    sshJump?: string
    createdAt: string | null
    createdBy: string | null
    cost: string
}) {
    const router = useRouter()
    const api = `/api/org/${orgSlug}/servers/${initial.uuid}`

    const [server, setServer] = useState(initial)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [power, setPower] = useState<Power | null>(null)
    const [force, setForce] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [titleDraft, setTitleDraft] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)

    const state = server.state as ServerState
    const actions = availableActions(state)
    const locked = busy !== null || state === 'maintenance'

    async function call(init: RequestInit) {
        const res = await fetch(api, { ...init, headers: { 'Content-Type': 'application/json' } })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`)
        return data as { server?: UpcloudServerDetail }
    }

    async function refresh(): Promise<UpcloudServerDetail> {
        const { server: next } = await call({ method: 'GET' })
        if (next) setServer(next)
        return next ?? server
    }

    // Follow a server through start/stop/restart until the provider settles.
    // While deleting, stopThenDelete does its own polling.
    useEffect(() => {
        if (server.state !== 'maintenance' || deleting) return
        const t = window.setTimeout(async () => {
            try {
                const res = await fetch(api)
                const data = res.ok ? await res.json() : null
                if (data?.server) setServer(data.server)
            } catch {}
        }, POLL_MS)
        return () => window.clearTimeout(t)
    }, [server, deleting, api])

    async function act(action: 'start' | 'stop' | 'restart', hard = false) {
        setBusy(action)
        setError(null)
        try {
            const { server: next } = await call({ method: 'POST', body: JSON.stringify({ action, hard }) })
            if (next) setServer(next)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The action failed.')
        } finally {
            setBusy(null)
            setPower(null)
            setForce(false)
        }
    }

    async function rename() {
        const title = titleDraft?.trim()
        if (!title || title === server.title) return setTitleDraft(null)
        setBusy('rename')
        setError(null)
        try {
            const { server: next } = await call({ method: 'PATCH', body: JSON.stringify({ title }) })
            if (next) setServer(next)
            setTitleDraft(null)
            router.refresh()
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The server could not be renamed.')
        } finally {
            setBusy(null)
        }
    }

    async function remove() {
        setBusy('Deleting the server…')
        setError(null)
        try {
            await stopThenDelete(state, {
                stop: async () => { await call({ method: 'POST', body: JSON.stringify({ action: 'stop' }) }) },
                getState: async () => (await refresh()).state as ServerState,
                remove: async () => { await call({ method: 'DELETE' }) },
                wait: (ms) => new Promise((r) => window.setTimeout(r, ms)),
            }, { onStep: setBusy })
            router.push(`/org/${orgSlug}/servers`)
            router.refresh()
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The server could not be deleted.')
            setBusy(null)
            setDeleting(false)
            refresh().catch(() => {})
        }
    }

    const ip = publicIpv4(server)
    const ssh = ip ? sshCommand(server.hostname, ip, sshJump) : null
    const zone = ZONE_META[server.zone]
    const location = sshJump ? 'Reverb (test host)' : zone ? `${zone.city}, ${zone.country}` : server.zone

    const headerActions = canManage && (
        <div className="flex flex-wrap gap-2">
            {actions.start && (
                <Button variant="primary" size="sm" disabled={locked} onClick={() => act('start')}>
                    <Icon name="play_arrow" size={14} /> Start
                </Button>
            )}
            {actions.restart && (
                <Button size="sm" disabled={locked} onClick={() => setPower('restart')}>
                    <Icon name="restart_alt" size={14} /> Restart
                </Button>
            )}
            {actions.stop && (
                <Button size="sm" disabled={locked} onClick={() => setPower('stop')}>
                    <Icon name="stop" size={14} /> Stop
                </Button>
            )}
        </div>
    )

    return (
        <div className="space-y-6">
            <PageHeader
                title={server.title}
                description={<span className="font-mono">{server.hostname}</span>}
                actions={headerActions}
            />

            {error && <Notice tone="error">{error}</Notice>}
            {(state === 'maintenance' || busy) && !error && (
                <p className="flex items-center gap-2 text-[14px] text-muted-foreground">
                    <Spinner size={13} />
                    {busy && busy.endsWith('…') ? busy : 'Working on it. This page updates by itself.'}
                </p>
            )}

            <Panel title="Overview">
                <dl className="divide-y divide-border">
                    <Row label="State"><Status tone={STATE_TONE[state] ?? 'neutral'}>{humanize(state)}</Status></Row>
                    <Row label="Location">
                        <span className="inline-flex items-center gap-2">
                            {!sshJump && zone && <span aria-hidden className={cn('fi shrink-0 rounded-[2px]', `fi-${zone.flag}`)} />}
                            {location}
                        </span>
                    </Row>
                    <Row label="Plan">{server.core_number} vCPU · {formatMemory(Number(server.memory_amount))}</Row>
                    <Row label="Public IPv4">{ip ? <CopyableIp ip={ip} /> : <span className="text-muted-foreground">Not assigned yet</span>}</Row>
                    {ssh && (
                        <Row label="Connect">
                            <span className="flex items-center gap-2">
                                <code className="min-w-0 truncate font-mono text-[13px]">{ssh}</code>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="shrink-0"
                                    onClick={() => {
                                        navigator.clipboard.writeText(ssh)
                                        setCopied(true)
                                        window.setTimeout(() => setCopied(false), 1500)
                                    }}
                                >
                                    <Icon name={copied ? 'check' : 'content_copy'} size={14} />
                                    {copied ? 'Copied' : 'Copy'}
                                </Button>
                            </span>
                        </Row>
                    )}
                    <Row label="Created">
                        {createdAt ? new Date(createdAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                        {createdBy && <span className="text-muted-foreground"> by {createdBy}</span>}
                    </Row>
                    <Row label="Cost">{cost}</Row>
                </dl>
            </Panel>

            {canManage && (
                <Panel title="Name" description="Visible to members of this organization. The hostname cannot be changed here.">
                    <div className="flex flex-wrap items-end gap-2">
                        <Field label="Name" className="min-w-0 flex-1">
                            <TextInput
                                value={titleDraft ?? server.title}
                                onChange={(e) => setTitleDraft(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') rename() }}
                                maxLength={64}
                                autoComplete="off"
                            />
                        </Field>
                        <Button
                            variant="primary"
                            disabled={busy !== null || titleDraft === null || !titleDraft.trim() || titleDraft.trim() === server.title}
                            onClick={rename}
                        >
                            {busy === 'rename' ? 'Saving…' : 'Save'}
                        </Button>
                    </div>
                </Panel>
            )}

            {canManage && (
                <Panel title="Delete server">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[14px] text-muted-foreground">
                            Deletes the server and its disk. This cannot be undone.{state === 'started' && ' A running server is stopped first.'}
                        </p>
                        <Button variant="danger" size="sm" disabled={locked || !actions.remove} onClick={() => setDeleting(true)}>
                            Delete server
                        </Button>
                    </div>
                </Panel>
            )}

            <ConfirmDialog
                open={power !== null}
                title={power === 'restart' ? `Restart ${server.title}?` : `Stop ${server.title}?`}
                description={
                    power === 'restart'
                        ? 'The server shuts down and starts again. Connections drop for a minute or two.'
                        : 'The server shuts down. Anything running on it stops until you start it again.'
                }
                confirmLabel={power === 'restart' ? 'Restart' : 'Stop'}
                tone="primary"
                busy={busy !== null}
                onConfirm={() => power && act(power, force)}
                onCancel={() => { setPower(null); setForce(false) }}
            >
                <label className="flex items-start gap-2 text-[14px] text-foreground">
                    <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-1" />
                    <span>
                        Force it
                        <span className="block text-[13px] text-muted-foreground">Cuts the power instead of asking the system to shut down. Use it only if a normal {power === 'restart' ? 'restart' : 'stop'} hangs.</span>
                    </span>
                </label>
            </ConfirmDialog>

            <ConfirmDialog
                open={deleting}
                title={`Delete ${server.title}?`}
                description={
                    state === 'started'
                        ? 'The server is running. It will be stopped first, then deleted with its disk. This cannot be undone.'
                        : 'The server and its disk are deleted. This cannot be undone.'
                }
                confirmLabel={state === 'started' ? 'Stop and delete' : 'Delete'}
                busy={busy !== null}
                onConfirm={remove}
                onCancel={() => setDeleting(false)}
            />
        </div>
    )
}
