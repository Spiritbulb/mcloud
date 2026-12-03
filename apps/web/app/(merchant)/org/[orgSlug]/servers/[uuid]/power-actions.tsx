'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { powerAction } from './actions'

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

/** Start, stop and restart in the panel header, through the powerAction server action. Delete is on Settings. */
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
            const res = await powerAction(orgSlug, uuid, action)
            setConfirm(null)
            if (res.ok) router.refresh()
            else setError(res.error)
        } catch {
            setConfirm(null)
            setError('That did not work. Try again.')
        } finally {
            setBusy(null)
        }
    }

    const working = state === 'maintenance'

    return (
        <div className="flex items-center gap-1.5">
            {error && (
                <span role="alert" title={error} className="max-w-[8rem] truncate text-[12px] text-destructive sm:max-w-[14rem]">
                    {error}
                </span>
            )}
            {working && (
                <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <Spinner size={13} /> <span className="max-sm:hidden">Working on it</span>
                </span>
            )}
            {state === 'started' && (
                <>
                    <Button size="sm" onClick={() => setConfirm('restart')} disabled={busy !== null}>Restart</Button>
                    <Button size="sm" variant="danger" onClick={() => setConfirm('stop')} disabled={busy !== null}>Stop</Button>
                </>
            )}
            {state === 'stopped' && (
                <Button size="sm" variant="primary" onClick={() => send('start')} disabled={busy !== null}>
                    {busy === 'start' && <Spinner size={12} />}
                    Start
                </Button>
            )}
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
