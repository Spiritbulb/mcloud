'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { updateAgentAction } from './actions'

/** "Update to x.y.z" next to the agent's version; the agent restarts on its own afterwards. */
export default function UpdateAgent({ orgSlug, uuid, to }: { orgSlug: string; uuid: string; to: string }) {
    const router = useRouter()
    const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
    const [error, setError] = useState<string | null>(null)

    async function run() {
        setState('busy')
        setError(null)
        try {
            const res = await updateAgentAction(orgSlug, uuid)
            if (res.ok) {
                setState('done')
                window.setTimeout(() => router.refresh(), 8000)
                return
            }
            setError(res.error)
        } catch {
            setError('That did not work. Try again.')
        }
        setState('idle')
    }

    if (state === 'done') return <span className="ml-2 text-[13px] text-muted-foreground">Updating to {to}…</span>
    return (
        <span className="ml-2 inline-flex items-center gap-1.5">
            <button type="button" onClick={run} disabled={state === 'busy'} className="text-[13px] font-medium text-primary hover:underline disabled:opacity-60">
                {state === 'busy' && <Spinner size={12} />} Update to {to}
            </button>
            {error && <span className="text-[13px] text-destructive">{error}</span>}
        </span>
    )
}
