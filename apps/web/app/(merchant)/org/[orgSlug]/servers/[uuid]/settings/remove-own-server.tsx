'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Notice } from '@mcloud/ui/kit/notice'
import { removeOwnServerAction } from '../actions'

/** Remove from mcloud (own servers only), behind a dialog that needs the server's name typed. The server re-checks the name. */
export default function RemoveOwnServer({ orgSlug, uuid, title }: { orgSlug: string; uuid: string; title: string }) {
    const router = useRouter()
    const [open, setOpen] = useState(false)
    const [typed, setTyped] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function remove() {
        setBusy(true)
        setError(null)
        try {
            const res = await removeOwnServerAction(orgSlug, uuid, typed)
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
            <Button variant="danger" onClick={() => { setTyped(''); setOpen(true) }} disabled={busy}>
                Remove from mcloud
            </Button>
            {error && <Notice tone="error">{error}</Notice>}
            <ConfirmDialog
                open={open}
                title="Remove this server from mcloud?"
                description="The panel forgets it and its agent stops connecting. Nothing on the machine is deleted."
                confirmLabel={busy ? 'Removing…' : 'Remove from mcloud'}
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
