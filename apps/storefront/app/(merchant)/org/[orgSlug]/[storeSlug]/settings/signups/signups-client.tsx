'use client'

import { useCallback, useEffect, useState } from 'react'
import { deleteSignup, exportSignups, listSignups, type SignupRow } from '@/lib/admin/signup-actions'
import { Badge } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Icon } from '@mcloud/ui/kit/icon'
import { LoadError } from '@mcloud/ui/kit/load-error'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Skeleton } from '@mcloud/ui/kit/skeleton'

/** Everyone who left an email or WhatsApp number in the store's Sign-up section. */
export default function SignupsClient({ storeId, storeSlug }: { storeId: string; storeSlug: string }) {
    const [rows, setRows] = useState<SignupRow[]>([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [target, setTarget] = useState<SignupRow | null>(null)
    const [busy, setBusy] = useState(false)

    /** Bumped by Retry: the effect below loads again. */
    const [attempt, setAttempt] = useState(0)
    const load = useCallback(() => { setLoading(true); setLoadError(null); setAttempt((n) => n + 1) }, [])

    useEffect(() => {
        let live = true
        listSignups(storeId)
            .catch(() => ({ ok: false as const, error: 'Could not load your sign-ups.' }))
            .then((r) => {
                if (!live) return
                if (r.ok) setRows(r.rows)
                else setLoadError(r.error)
                setLoading(false)
            })
        return () => { live = false }
    }, [storeId, attempt])

    async function download() {
        setActionError(null)
        const r = await exportSignups(storeId).catch(() => ({ ok: false as const, error: 'Could not export. Try again.' }))
        if (!r.ok) return setActionError(r.error)
        const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }))
        const a = document.createElement('a')
        a.href = url
        a.download = `${storeSlug}-sign-ups.csv`
        a.click()
        URL.revokeObjectURL(url)
    }

    async function remove() {
        if (!target) return
        setBusy(true)
        const r = await deleteSignup(storeId, target.id).catch(() => ({ ok: false as const, error: 'Could not remove them. Try again.' }))
        setBusy(false)
        if (!r.ok) return setActionError(r.error)
        setRows((all) => all.filter((x) => x.id !== target.id))
        setTarget(null)
    }

    const emails = rows.filter((r) => r.kind === 'email').length
    return (
        <div className="space-y-6">
            <PageHeader
                title="Sign-ups"
                description={rows.length
                    ? `${emails} by email, ${rows.length - emails} on WhatsApp. They agreed to hear from you; remove anyone who asks.`
                    : 'People who sign up through a Sign-up section on your site.'}
                actions={rows.length > 0 && (
                    <Button onClick={() => void download()}>
                        <Icon name="download" size={16} />
                        Export CSV
                    </Button>
                )}
            />
            {actionError && <Notice tone="error">{actionError}</Notice>}
            <Panel flush>
                {loadError && !loading ? (
                    <LoadError message={loadError} onRetry={load} />
                ) : loading ? (
                    <SignupsSkeleton />
                ) : rows.length === 0 ? (
                    <EmptyState
                        icon="contact_mail"
                        title="No sign-ups yet"
                        description="Add a Sign-up section to your home page in the Editor. Everyone who signs up appears here."
                    />
                ) : (
                    <ul className="divide-y divide-border">
                        {rows.map((r) => (
                            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                                <Icon name={r.kind === 'email' ? 'mail' : 'chat'} size={18} className="text-muted-foreground" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[0.875rem] font-medium">{r.kind === 'whatsapp' ? `+${r.value}` : r.value}</span>
                                    <span className="block text-[0.8125rem] text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</span>
                                </span>
                                <Badge tone="neutral">{r.kind === 'email' ? 'Email' : 'WhatsApp'}</Badge>
                                <Button size="sm" variant="ghost" aria-label={`Remove ${r.value}`} onClick={() => setTarget(r)}>
                                    <Icon name="delete" size={15} />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </Panel>
            <ConfirmDialog
                open={target !== null}
                title="Remove from your list?"
                description="They are deleted for good. Do this when someone asks to stop hearing from you."
                confirmLabel="Remove"
                busy={busy}
                onConfirm={() => void remove()}
                onCancel={() => setTarget(null)}
            />
        </div>
    )
}

/** Placeholder sign-ups with the same rows as the real list, so nothing moves when they arrive. */
function SignupsSkeleton() {
    return (
        <ul role="status" aria-busy className="divide-y divide-border">
            {[0, 1, 2, 3].map((i) => (
                <li key={i} aria-hidden className="flex items-center gap-3 px-4 py-3">
                    <Skeleton className="h-[18px] w-[18px] rounded-full" />
                    <span className="min-w-0 flex-1 space-y-1.5">
                        <Skeleton className="h-3.5" style={{ width: `${[46, 58, 38, 52][i]}%` }} />
                        <Skeleton className="h-3 w-20" />
                    </span>
                    <Skeleton className="h-5 w-16 rounded-full" />
                    <Skeleton className="h-8 w-8 rounded-md" />
                </li>
            ))}
            <li className="sr-only">Loading sign-ups…</li>
        </ul>
    )
}
