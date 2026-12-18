'use client'

import { useState, useSyncExternalStore } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { cleanCode, isCodeReady } from '@/lib/signup-code-logic'

const FIELD = 'w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-sm transition-colors bg-transparent'
const PRIMARY = 'w-full bg-(--sf-primary) text-(--sf-on-primary) py-2.5 text-sm tracking-wide hover:opacity-80 transition-colors disabled:opacity-40'
const LINK = 'underline underline-offset-4 hover:text-(--sf-foreground) disabled:opacity-40'

// Same-origin, so a custom-domain sign-in is tied to this browser before it leaves for Google.
const googleHref = (target: string) => `/api/shopper/start?return=${encodeURIComponent(target)}`
const noSubscribe = () => () => {}
const currentHref = () => window.location.href

// Sign in or create an account in one step: Google, or an emailed code typed in place. No passwords.
// A good code sets the session cookie; the caller reacts to `user` (or to onSignedIn).
export function ShopperSignIn({ returnTo, onSignedIn }: { returnTo?: string; onSignedIn?: () => void }) {
    const { sendCode, verifyCode } = useCustomerAuth()
    const [email, setEmail] = useState('')
    const [code, setCode] = useState('')
    const [step, setStep] = useState<'email' | 'code'>('email')
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

    // Without a returnTo the shopper comes back to the page they are on. The server (and hydration)
    // has no location, so the href is filled in on the client right after mount.
    const here = useSyncExternalStore(noSubscribe, currentHref, () => null)
    const googleUrl = googleHref(returnTo ?? here ?? '/')

    const handleEmail = async (e: React.FormEvent) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        const { error } = await sendCode(email.trim())
        setBusy(false)
        if (error) return setError(error)
        setCode('')
        setStep('code')
    }

    const handleCode = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!isCodeReady(code)) return setError('Enter the code from the email.')
        setBusy(true)
        setError(null)
        setNotice(null)
        const { error } = await verifyCode(email.trim(), code)
        setBusy(false)
        if (error) return setError(error)
        onSignedIn?.()
    }

    const handleResend = async () => {
        setBusy(true)
        setError(null)
        setNotice(null)
        const { error } = await sendCode(email.trim())
        setBusy(false)
        if (error) return setError(error)
        setCode('')
        setNotice('New code sent. Use the latest one.')
    }

    const useDifferentEmail = () => {
        setStep('email')
        setCode('')
        setError(null)
        setNotice(null)
    }

    if (step === 'code') {
        return (
            <form onSubmit={handleCode} className="space-y-4">
                <p className="text-sm text-(--sf-foreground-subtle)">
                    Enter the code we sent to <strong className="text-(--sf-foreground) break-all">{email.trim()}</strong>
                </p>
                <div className="space-y-1.5">
                    <label htmlFor="shopper-code" className="text-sm font-medium">Code</label>
                    <input
                        id="shopper-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        value={code}
                        onChange={e => setCode(cleanCode(e.target.value))}
                        required
                        className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-2xl tracking-[0.4em] font-mono transition-colors bg-transparent"
                    />
                </div>

                {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}
                {notice && <p className="text-sm text-(--sf-foreground-subtle)" role="status">{notice}</p>}

                <button type="submit" disabled={busy || !isCodeReady(code)} className={PRIMARY}>
                    {busy ? 'Checking…' : 'Sign in'}
                </button>

                <div className="flex items-center justify-between text-sm text-(--sf-foreground-subtle)">
                    <button type="button" onClick={useDifferentEmail} className={LINK}>Use a different email</button>
                    <button type="button" onClick={handleResend} disabled={busy} className={LINK}>Send a new code</button>
                </div>
            </form>
        )
    }

    return (
        <div className="space-y-4">
            <a
                href={googleUrl}
                className="block w-full border border-(--sf-border-strong) py-2.5 text-center text-sm tracking-wide hover:opacity-80 transition-colors"
            >
                Continue with Google
            </a>

            <p className="text-center text-xs text-(--sf-foreground-subtle)">or use your email</p>

            <form onSubmit={handleEmail} className="space-y-4">
                <div className="space-y-1.5">
                    <label htmlFor="shopper-email" className="text-sm font-medium">Email</label>
                    <input
                        id="shopper-email"
                        type="email"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        required
                        autoComplete="email"
                        className={FIELD}
                    />
                </div>

                {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}

                <button type="submit" disabled={busy} className={PRIMARY}>
                    {busy ? 'Sending…' : 'Email me a code'}
                </button>
            </form>
        </div>
    )
}
