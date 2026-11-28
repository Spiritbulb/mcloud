'use client'
// Runs a panel server action from a client component: tracks which control is busy, keeps the last
// error to show, and refreshes the page's server data when the action worked.
import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ActionResult } from './actions'

export function usePanelRunner() {
    const router = useRouter()
    const [busyKey, setBusyKey] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const run = useCallback(
        async <T,>(key: string, action: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> => {
            setBusyKey(key)
            setError(null)
            let result: ActionResult<T>
            try {
                result = await action()
            } catch {
                result = { ok: false, error: 'Could not reach the platform. Check your connection and try again.' }
            }
            setBusyKey(null)
            if (result.ok) router.refresh()
            else setError(result.error)
            return result
        },
        [router],
    )

    return { busyKey, error, setError, run }
}
