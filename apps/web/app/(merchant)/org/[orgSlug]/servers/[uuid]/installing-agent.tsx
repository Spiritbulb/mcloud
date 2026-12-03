'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { Notice } from '@mcloud/ui/kit/notice'
import { Spinner } from '@mcloud/ui/kit/skeleton'

/** Enrolment usually lands within a minute or two of create; after this the page stops checking by itself. */
const POLL_MS = 5_000
const POLL_MAX = 60 // five minutes

/**
 * Shown while the agent's one-time token is still valid but it has not enrolled. Re-renders the page
 * every few seconds so the panel appears on its own, and offers a manual refresh.
 */
export default function InstallingAgent() {
    const router = useRouter()
    const [refreshing, startRefresh] = useTransition()
    const [gaveUp, setGaveUp] = useState(false)

    useEffect(() => {
        let tries = 0
        const t = window.setInterval(() => {
            tries += 1
            if (tries > POLL_MAX) {
                window.clearInterval(t)
                setGaveUp(true)
                return
            }
            router.refresh()
        }, POLL_MS)
        return () => window.clearInterval(t)
    }, [router])

    return (
        <Notice className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
                {!gaveUp && <Spinner size={13} />}
                {gaveUp
                    ? 'The panel agent is taking longer than usual to install. Refresh to check again.'
                    : 'Give us a moment to install the panel agent. This page updates on its own.'}
            </span>
            <Button size="sm" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing}>
                {refreshing && <Spinner size={12} />} Refresh
            </Button>
        </Notice>
    )
}
