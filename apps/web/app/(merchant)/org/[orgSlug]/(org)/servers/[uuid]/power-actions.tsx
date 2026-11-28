'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Notice } from '@mcloud/ui/kit/notice'
import { Spinner } from '@mcloud/ui/kit/skeleton'

type Power = 'start' | 'stop' | 'restart'

const COPY: Record<Exclude<Power, 'start'>, { title: string; body: string; confirm: string }> = {
    stop: {
        title: 'Stop this server?',
        body: 'Everything running on it goes offline until you start it again.',
        confirm: 'Stop server',
    },
    restart: {
        title: 'Restart this server?',
        body: 'It will be unreachable for a minute or so while it restarts.',
        confirm: 'Restart server',
    },
}

/** Start, stop and restart, through the existing /api/org/[orgSlug]/servers/[uuid] route. */
export default function PowerActions({ orgSlug, uuid, state }: { orgSlug: string; uuid: string; state: string }) {
    const router = useRouter()
    const [confirm, setConfirm] = useState<Exclude<Power, 'start'> | null>(null)
    const [busy, setBusy] = useState<Power | null>(null)
    const [error, setError] = useState<string | null>(null)

    // UpCloud changes state in the background. Keep checking while it is working on it.
    useEffect(() => {
        if (state !== 'maintenance') return
        const t = window.setInterval(() => router.refresh(), 5000)
        return () => window.clearInterval(t)
    }, [state, router])

    async function send(action: Power) {
        setBusy(action)
        setError(null)
        try {
            const res = await fetch(`/api/org/${orgSlug}/servers/${uuid}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action }),
            })
            if (!res.ok) {
                const body = (await res.json().catch(() => null)) as { error?: string } | null
                throw new Error(body?.error ?? 'That did not work. Try again.')
            }
            setConfirm(null)
            router.refresh()
        } catch (e) {
            setConfirm(null)
            setError(e instanceof Error ? e.message : 'That did not work. Try again.')
        } finally {
            setBusy(null)
        }
    }

    const working = state === 'maintenance'

    return (
        <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap items-center justify-end gap-2">
                {working && (
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                        <Spinner size={13} /> Working on it
                    </span>
                )}
                {state === 'started' && (
                    <>
                        <Button onClick={() => setConfirm('restart')} disabled={busy !== null}>Restart</Button>
                        <Button variant="danger" onClick={() => setConfirm('stop')} disabled={busy !== null}>Stop</Button>
                    </>
                )}
                {state === 'stopped' && (
                    <Button variant="primary" onClick={() => send('start')} disabled={busy !== null}>
                        {busy === 'start' && <Spinner size={13} />}
                        Start
                    </Button>
                )}
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <ConfirmDialog
                open={confirm !== null}
                title={confirm ? COPY[confirm].title : ''}
                description={confirm ? COPY[confirm].body : undefined}
                confirmLabel={confirm ? COPY[confirm].confirm : 'Confirm'}
                tone={confirm === 'restart' ? 'primary' : 'danger'}
                busy={busy !== null}
                onConfirm={() => confirm && send(confirm)}
                onCancel={() => setConfirm(null)}
            />
        </div>
    )
}
