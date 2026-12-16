'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, buttonClass } from '@mcloud/ui/kit/button'
import { Field, TextInput } from '@mcloud/ui/kit/form'
import { Notice } from '@mcloud/ui/kit/notice'
import { Panel } from '@mcloud/ui/kit/panel'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { CopyableText } from '@/components/copy'
import { ownServerTitleError } from '@/lib/own-server-logic'
import { addOwnServerAction } from './actions'
import { AGENT_ROOT_NOTE } from '@/lib/server-agent/install-note'

/** Names the server, then shows the one-time install command (shown once; only its hash is stored). */
export default function AddOwnServer({ orgSlug, limitReached }: { orgSlug: string; limitReached: string | null }) {
    const [title, setTitle] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [added, setAdded] = useState<{ uuid: string; command: string } | null>(null)

    async function submit(e: React.FormEvent) {
        e.preventDefault()
        const invalid = ownServerTitleError(title)
        if (invalid) return setError(invalid)
        setBusy(true)
        setError(null)
        try {
            const res = await addOwnServerAction(orgSlug, title)
            if (res.ok) setAdded(res.data)
            else setError(res.error)
        } catch {
            setError('That did not work. Try again.')
        } finally {
            setBusy(false)
        }
    }

    if (added) {
        return (
            <Panel>
                <div className="space-y-3 text-[13px]">
                    <p className="text-foreground">Run this on the server. The token works once, for 24 hours.</p>
                    <CopyableText text={added.command} />
                    <p className="text-muted-foreground">{AGENT_ROOT_NOTE}</p>
                    <Link href={`/org/${orgSlug}/servers/${added.uuid}`} className={buttonClass('primary')}>
                        Open the server
                    </Link>
                </div>
            </Panel>
        )
    }
    if (limitReached) {
        return (
            <Panel>
                <Notice tone="info">{limitReached}</Notice>
            </Panel>
        )
    }
    return (
        <Panel>
            <form onSubmit={submit} className="max-w-md space-y-4">
                <Field label="Name" hint="Something you will recognise, such as reverb.">
                    <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={64} autoFocus />
                </Field>
                {error && <Notice tone="error">{error}</Notice>}
                <Button type="submit" disabled={busy}>
                    {busy && <Spinner size={13} />}
                    Add server
                </Button>
            </form>
        </Panel>
    )
}
