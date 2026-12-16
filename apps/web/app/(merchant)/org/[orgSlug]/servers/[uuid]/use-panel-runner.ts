'use client'
// Runs a panel server action from a client component: tracks which control is busy and keeps the
// last error to show.
//
// Every panel action ends with revalidatePath (runServerAction), so its answer already carries the
// page's fresh server data: one round trip, no router.refresh() after it (that fetched the whole
// page, and asked the agent everything, a second time). The action runs inside a transition, so the
// pressed control keeps its spinner, and any optimistic change made in `optimistic` stays on screen,
// until the fresh page is showing. A failed action drops the optimistic change by itself.
import { useCallback, useState, useTransition } from 'react'
import type { ActionResult } from './actions'

const UNREACHABLE = 'Could not reach the platform. Check your connection and try again.'

export function usePanelRunner() {
    const [pending, startTransition] = useTransition()
    const [busyKey, setBusyKey] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const run = useCallback(
        <T,>(key: string, action: () => Promise<ActionResult<T>>, optimistic?: () => void): Promise<ActionResult<T>> =>
            new Promise((resolve) => {
                setBusyKey(key)
                setError(null)
                startTransition(async () => {
                    optimistic?.()
                    let result: ActionResult<T>
                    try {
                        result = await action()
                    } catch {
                        result = { ok: false, error: UNREACHABLE }
                    }
                    if (!result.ok) setError(result.error)
                    resolve(result)
                })
            }),
        [],
    )

    // The key counts only while the transition runs; the stale key left after it is never shown.
    return { busyKey: pending ? busyKey : null, error, setError, run }
}
