'use client'

import { useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Notice } from '@mcloud/ui/kit/notice'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { CopyableText } from '@/components/copy'
import { AGENT_ROOT_NOTE } from '@/lib/server-agent/install-note'
import { reinstallAgentAction } from './actions'

/** Mints a one-time token and shows the command that (re)installs the panel agent over SSH. */
export default function ReinstallAgent({ orgSlug, uuid }: { orgSlug: string; uuid: string }) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [command, setCommand] = useState<{ text: string; sudo: boolean } | null>(null)

    async function start() {
        setBusy(true)
        setError(null)
        try {
            const res = await reinstallAgentAction(orgSlug, uuid)
            if (res.ok) setCommand({ text: res.data.command, sudo: res.data.sudo })
            else setError(res.error)
        } catch {
            setError('That did not work. Try again.')
        } finally {
            setBusy(false)
        }
    }

    if (command) {
        return (
            <div className="space-y-2 rounded-lg border border-border px-4 py-3 text-[13px]">
                <p className="text-foreground">
                    {command.sudo ? 'Connect to the server over SSH and run:' : 'Connect to the server over SSH as root and run:'}
                </p>
                <CopyableText text={command.text} />
                <p className="text-muted-foreground">
                    The command works once, within 24 hours. The panel reconnects about a minute after it finishes.
                </p>
                <p className="text-muted-foreground">{AGENT_ROOT_NOTE}</p>
            </div>
        )
    }
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Button onClick={start} disabled={busy}>
                {busy && <Spinner size={13} />}
                Reinstall agent
            </Button>
            {error && <Notice tone="error">{error}</Notice>}
        </div>
    )
}
