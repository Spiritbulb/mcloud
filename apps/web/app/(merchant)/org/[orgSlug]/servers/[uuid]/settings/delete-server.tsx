'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Notice } from '@mcloud/ui/kit/notice'
import { deleteServerAction } from '../actions'

/** Delete, behind a dialog that needs the server's name typed. The server re-checks the name. */
export default function DeleteServer({ orgSlug, uuid, title, disabled }: { orgSlug: string; uuid: string; title: string; disabled?: boolean }) {
    const router = useRouter()
    const [open, setOpen] = useState(false)
    const [typed, setTyped] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function remove() {
        setBusy(true)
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
        setOpen(false)
        setBusy(false)
    }

    return (
        <div className="space-y-3">
            <Button variant="danger" onClick={() => { setTyped(''); setOpen(true) }} disabled={disabled || busy}>
                Delete server
            </Button>
            {error && <Notice tone="error">{error}</Notice>}
            <ConfirmDialog
                open={open}
                title="Delete this server?"
                description="The server and its disk are deleted for good, along with everything on it. Billing stops now. This can't be undone."
                confirmLabel={busy ? 'Deleting…' : 'Delete server'}
                tone="danger"
                busy={busy}
                confirmDisabled={typed.trim() !== title}
                onConfirm={remove}
                onCancel={() => setOpen(false)}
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
