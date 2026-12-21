// contexts/CustomerAuthContext.tsx
'use client'

import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react'
import { STORE_API } from '@/lib/api-base'
import { ME_ASKED_KEY, authStateFromMe, shouldAskMe } from '@/lib/shopper-auth-state-logic'
import { hasShopperHint } from '@mcloud/auth/shopper-hint'

// The shopper's session is a host-only httpOnly cookie, so the browser learns who is signed in only by
// asking the store's auth routes. Nothing here touches the database.
// `user` is set only once the shopper has accepted the Reach terms. Before that a signed-in shopper
// has `pendingTerms` instead, and the sign-in panel shows the consent step (`acceptTerms`).
interface CustomerAuthContextType {
    user: { email: string } | null
    pendingTerms: { email: string } | null
    loading: boolean
    refresh: () => Promise<void>
    sendCode: (email: string) => Promise<{ error: string | null }>
    verifyCode: (email: string, code: string) => Promise<{ error: string | null }>
    signOut: () => Promise<void>
    acceptTerms: () => Promise<{ error: string | null }>
}

const CustomerAuthContext = createContext<CustomerAuthContextType | null>(null)

const GENERIC_ERROR = 'Something went wrong. Try again.'

export function CustomerAuthProvider({ storeSlug, children }: { storeSlug: string; children: React.ReactNode }) {
    const [user, setUser] = useState<{ email: string } | null>(null)
    const [pendingTerms, setPendingTerms] = useState<{ email: string } | null>(null)
    const [loading, setLoading] = useState(true)
    const base = `${STORE_API}/store/${encodeURIComponent(storeSlug)}/auth`

    const refresh = useCallback(async () => {
        try {
            const res = await fetch(`${base}/me`, { credentials: 'include', cache: 'no-store' })
            const body = res.ok ? ((await res.json()) as { email: string | null; needsTerms?: boolean }) : null
            const state = authStateFromMe(body)
            setUser(state.user)
            setPendingTerms(state.pendingTerms)
        } catch {
            setUser(null)
            setPendingTerms(null)
        }
        setLoading(false)
    }, [base])

    useEffect(() => {
        // Ask the server only when someone may be signed in (shouldAskMe): every other visit to a cached
        // store page then makes no request at all.
        let asked = false
        try { asked = sessionStorage.getItem(ME_ASKED_KEY) === '1' } catch { /* storage blocked: ask */ }
        if (!shouldAskMe(hasShopperHint(document.cookie), asked)) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- settles the signed-out state once on mount
            setLoading(false)
            return
        }
        try { sessionStorage.setItem(ME_ASKED_KEY, '1') } catch { /* fine: asks again next page */ }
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

    const acceptTerms = useCallback(async () => {
        const { error } = await post('terms', { accepted: true })
        if (!error) await refresh()
        return { error }
    }, [post, refresh])

    const value = useMemo(
        () => ({ user, pendingTerms, loading, refresh, sendCode, verifyCode, signOut, acceptTerms }),
        [user, pendingTerms, loading, refresh, sendCode, verifyCode, signOut, acceptTerms],
    )

    return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>
}

export function useCustomerAuth() {
    const ctx = useContext(CustomerAuthContext)
    if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider')
    return ctx
}
