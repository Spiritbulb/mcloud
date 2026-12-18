// contexts/CustomerAuthContext.tsx
'use client'

import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react'
import { STORE_API } from '@/lib/api-base'

// The shopper's session is a host-only httpOnly cookie, so the browser learns who is signed in only by
// asking the store's auth routes. Nothing here touches the database.
interface CustomerAuthContextType {
    user: { email: string } | null
    loading: boolean
    refresh: () => Promise<void>
    sendCode: (email: string) => Promise<{ error: string | null }>
    verifyCode: (email: string, code: string) => Promise<{ error: string | null }>
    signOut: () => Promise<void>
}

const CustomerAuthContext = createContext<CustomerAuthContextType | null>(null)

const GENERIC_ERROR = 'Something went wrong. Try again.'

export function CustomerAuthProvider({ storeSlug, children }: { storeSlug: string; children: React.ReactNode }) {
    const [user, setUser] = useState<{ email: string } | null>(null)
    const [loading, setLoading] = useState(true)
    const base = `${STORE_API}/store/${encodeURIComponent(storeSlug)}/auth`

    const refresh = useCallback(async () => {
        try {
            const res = await fetch(`${base}/me`, { credentials: 'include', cache: 'no-store' })
            const body = res.ok ? ((await res.json()) as { email: string | null }) : null
            setUser(body?.email ? { email: body.email } : null)
        } catch {
            setUser(null)
        }
        setLoading(false)
    }, [base])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the session once on mount
        void refresh()
    }, [refresh])

    const post = useCallback(async (path: string, payload: object) => {
        try {
            const res = await fetch(`${base}/${path}`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })
            if (res.ok) return { res, error: null }
            const body = (await res.json().catch(() => null)) as { error?: string } | null
            return { res, error: body?.error ?? GENERIC_ERROR }
        } catch {
            return { res: null, error: GENERIC_ERROR }
        }
    }, [base])

    const sendCode = useCallback(async (email: string) => {
        const { error } = await post('code', { email })
        return { error }
    }, [post])

    const verifyCode = useCallback(async (email: string, code: string) => {
        const { error } = await post('verify', { email, code })
        if (!error) await refresh()
        return { error }
    }, [post, refresh])

    const signOut = useCallback(async () => {
        await post('signout', {})
        await refresh()
    }, [post, refresh])

    const value = useMemo(
        () => ({ user, loading, refresh, sendCode, verifyCode, signOut }),
        [user, loading, refresh, sendCode, verifyCode, signOut],
    )

    return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>
}

export function useCustomerAuth() {
    const ctx = useContext(CustomerAuthContext)
    if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider')
    return ctx
}
