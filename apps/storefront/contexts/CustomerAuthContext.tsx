// contexts/CustomerAuthContext.tsx
'use client'

import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { createCustomerClient } from '@mcloud/db/customer-client'

// Supabase's AuthError carries a machine-readable `code` (e.g. email_not_confirmed, otp_expired).
type AuthResultError = (Error & { code?: string }) | null

interface CustomerAuthContextType {
    user: User | null
    session: Session | null
    loading: boolean
    signUp: (email: string, password: string, redirectTo?: string) => Promise<{ error: AuthResultError }>
    signIn: (email: string, password: string) => Promise<{ error: AuthResultError }>
    verifySignupCode: (email: string, code: string) => Promise<{ error: AuthResultError }>
    resendSignupCode: (email: string) => Promise<{ error: AuthResultError }>
    signOut: () => Promise<void>
    refreshUser: () => Promise<void>
}

const CustomerAuthContext = createContext<CustomerAuthContextType | null>(null)

export function CustomerAuthProvider({ children }: { children: React.ReactNode }) {
    const supabase = createCustomerClient()
    const [user, setUser] = useState<User | null>(null)
    const [session, setSession] = useState<Session | null>(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session)
            setUser(session?.user ?? null)
            setLoading(false)
        })

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session)
            setUser(session?.user ?? null)
        })

        return () => subscription.unsubscribe()
    }, [supabase.auth])

    const refreshUser = useCallback(async () => {
        const { data: { user } } = await supabase.auth.getUser()
        setUser(user)
    }, [supabase.auth])

    const signUp = useCallback(async (email: string, password: string, redirectTo?: string) => {
        // Auth signup only. The customers row is provisioned lazily on the first
        // authenticated load (getStoreCustomer), since email confirmation means
        // there's no session here to authorize a write.
        // The email carries a code ({{ .Token }}) that the page checks with verifySignupCode.
        // redirectTo only matters to a template that still sends {{ .ConfirmationURL }}: it
        // brings the shopper back to the store they signed up on, not the project's Site URL.
        const { error } = await supabase.auth.signUp({
            email,
            password,
            options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
        })
        if (error) return { error }
        return { error: null }
    }, [supabase.auth])

    const signIn = useCallback(async (email: string, password: string) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        return { error: error ?? null }
    }, [supabase.auth])

    // A good code confirms the email and signs the shopper in; onAuthStateChange picks up the session.
    const verifySignupCode = useCallback(async (email: string, code: string) => {
        const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
        return { error: error ?? null }
    }, [supabase.auth])

    const resendSignupCode = useCallback(async (email: string) => {
        const { error } = await supabase.auth.resend({ type: 'signup', email })
        return { error: error ?? null }
    }, [supabase.auth])

    const signOut = useCallback(async () => {
        await supabase.auth.signOut()
    }, [supabase.auth])

    return (
        <CustomerAuthContext.Provider value={{ user, session, loading, signUp, signIn, verifySignupCode, resendSignupCode, signOut, refreshUser }}>
            {children}
        </CustomerAuthContext.Provider>
    )
}

export function useCustomerAuth() {
    const ctx = useContext(CustomerAuthContext)
    if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider')
    return ctx
}