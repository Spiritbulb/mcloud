'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Notice } from '@mcloud/ui/kit/notice'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { deleteServerAction, powerAction } from './actions'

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

/** Start, stop, restart and delete, through the powerAction and deleteServerAction server actions. */
export default function PowerActions({ orgSlug, uuid, state, title }: { orgSlug: string; uuid: string; state: string; title: string }) {
    const router = useRouter()
    const [confirm, setConfirm] = useState<Exclude<Power, 'start'> | null>(null)
    const [busy, setBusy] = useState<Power | 'delete' | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [deleting, setDeleting] = useState(false)
    const [typed, setTyped] = useState('')

    async function remove() {
        setBusy('delete')
        setError(null)
        try {
            const res = await deleteServerAction(orgSlug, uuid, typed)
            if (res.ok) {
                router.push(`/org/${orgSlug}/servers`)
                router.refresh()
                return
            }
            setError(res.error)
        } catch {
            setError('That did not work. Try again.')
        }
        setDeleting(false)
        setBusy(null)
    }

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
                {!working && (
                    <Button variant="danger" onClick={() => { setTyped(''); setDeleting(true) }} disabled={busy !== null}>
                        Delete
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
            <ConfirmDialog
                open={deleting}
                title="Delete this server?"
                description="The server and its disk are deleted for good, along with everything on it. Billing stops now. This can't be undone."
                confirmLabel={busy === 'delete' ? 'Deleting…' : 'Delete server'}
                tone="danger"
                busy={busy === 'delete'}
                confirmDisabled={typed.trim() !== title}
                onConfirm={remove}
                onCancel={() => setDeleting(false)}
            >
                <label className="block text-[13px] text-muted-foreground">
                    Type <span className="font-medium text-foreground">{title}</span> to confirm
                    <input
                        className="mt-1.5 block w-full rounded-md border border-border bg-background px-3 py-2 text-[14px] text-foreground"
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                    />
                </label>
            </ConfirmDialog>
        </div>
    )
}
