'use client'

import { useState, useSyncExternalStore } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useStoreContext } from '@/contexts/StoreContext'
import { ReachLogo } from '@/components/reach-logo'
import { cleanCode, isCodeReady } from '@/lib/signup-code-logic'

const FIELD = 'w-full rounded-(--sf-border-radius) border border-(--sf-border-strong) bg-(--sf-background) px-3 py-2.5 text-sm outline-none transition-colors focus:border-(--sf-foreground)'
const PRIMARY = 'w-full rounded-(--sf-border-radius) bg-(--sf-primary) text-(--sf-on-primary) py-3 text-sm font-medium tracking-wide hover:opacity-90 transition-opacity disabled:opacity-40'
const LINK = 'underline underline-offset-4 hover:text-(--sf-foreground) disabled:opacity-40'

export const TERMS_URL = 'https://www.spiritb.uk/terms'

// Same-origin, so a custom-domain sign-in is tied to this browser before it leaves for Google.
const googleHref = (target: string) => `/api/shopper/start?return=${encodeURIComponent(target)}`
const noSubscribe = () => () => {}
const currentHref = () => window.location.href

function GoogleMark() {
    // Google's "G" in its own brand colours, as Google's sign-in guidelines require.
    return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-4 w-4 shrink-0">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />{/* sf-allow-fixed */}
            <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />{/* sf-allow-fixed */}
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />{/* sf-allow-fixed */}
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />{/* sf-allow-fixed */}
        </svg>
    )
}

// "Reach" heading over every step: one account for every Reach store, this one named underneath.
function ReachHeader({ title, subtitle }: { title: string; subtitle?: string }) {
    return (
        <div className="space-y-3 text-center">
            <ReachLogo className="mx-auto h-5 w-auto text-(--sf-foreground)" />
            <div className="space-y-1">
                <h2 className="text-xl font-medium tracking-tight text-(--sf-heading)">{title}</h2>
                {subtitle && <p className="text-sm text-(--sf-foreground-subtle)">{subtitle}</p>}
            </div>
        </div>
    )
}

// The one-time Reach consent step, for a signed-in identity that has not accepted the terms yet.
function TermsStep({ email, onDone }: { email: string; onDone?: () => void }) {
    const { acceptTerms, signOut } = useCustomerAuth()
    const { name } = useStoreContext()
    const [agreed, setAgreed] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!agreed) return
        setBusy(true)
        setError(null)
        const { error } = await acceptTerms()
        setBusy(false)
        if (error) return setError(error)
        onDone?.()
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-6">
            <ReachHeader
                title="Welcome to Reach"
                subtitle={`Your Reach account works in every Reach store${name ? `, including ${name}` : ''}.`}
            />

            <p className="text-center text-sm text-(--sf-foreground-subtle)">
                Signed in as <strong className="font-medium text-(--sf-foreground) break-all">{email}</strong>
            </p>

            <label className="flex items-start gap-3 rounded-(--sf-border-radius) border border-(--sf-border) bg-(--sf-muted) p-4 text-sm leading-relaxed cursor-pointer">
                <input
                    type="checkbox"
                    checked={agreed}
                    onChange={e => setAgreed(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-(--sf-primary)"
                />
                <span>
                    I accept Spiritbulb&apos;s{' '}
                    <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                        terms of service
                    </a>{' '}
                    and allow Reach to create and manage my account for this store and other stores in the marketplace.
                </span>
            </label>

            {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}

            <button type="submit" disabled={busy || !agreed} className={PRIMARY}>
                {busy ? 'Saving…' : 'Continue'}
            </button>

            <p className="text-center text-sm text-(--sf-foreground-subtle)">
                Not you?{' '}
                <button type="button" data-variant="link" onClick={() => void signOut()} className={LINK}>Sign out</button>
            </p>
        </form>
    )
}

// Sign in or create a Reach account in one step: Google, or an emailed code typed in place. No passwords.
// A good code sets the session cookie. A shopper who has not accepted the Reach terms then gets the
// consent step; once accepted the caller reacts to `user` (or to onSignedIn).
export function ShopperSignIn({ returnTo, onSignedIn }: { returnTo?: string; onSignedIn?: () => void }) {
    const { sendCode, verifyCode, pendingTerms } = useCustomerAuth()
    const { name } = useStoreContext()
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

    if (pendingTerms) return <TermsStep email={pendingTerms.email} onDone={onSignedIn} />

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
        setStep('email')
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
            <form onSubmit={handleCode} className="space-y-6">
                <ReachHeader title="Check your email" />
                <p className="text-center text-sm text-(--sf-foreground-subtle)">
                    Enter the 6-digit code we sent to <strong className="font-medium text-(--sf-foreground) break-all">{email.trim()}</strong>
                </p>
                <div className="space-y-1.5">
                    <label htmlFor="shopper-code" className="sr-only">Code</label>
                    <input
                        id="shopper-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        value={code}
                        onChange={e => setCode(cleanCode(e.target.value))}
                        required
                        placeholder="••••••"
                        className={`${FIELD} text-center text-2xl tracking-[0.5em] font-mono py-3`}
                    />
                </div>

                {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}
                {notice && <p className="text-sm text-(--sf-foreground-subtle)" role="status">{notice}</p>}

                <button type="submit" disabled={busy || !isCodeReady(code)} className={PRIMARY}>
                    {busy ? 'Checking…' : 'Sign in'}
                </button>

                <div className="flex items-center justify-between text-sm text-(--sf-foreground-subtle)">
                    <button type="button" data-variant="link" onClick={useDifferentEmail} className={LINK}>Use a different email</button>
                    <button type="button" data-variant="link" onClick={handleResend} disabled={busy} className={LINK}>Send a new code</button>
                </div>
            </form>
        )
    }

    return (
        <div className="space-y-6">
            <ReachHeader
                title="Sign in with your Reach account"
                subtitle={name ? `to continue to ${name}` : undefined}
            />

            <a
                href={googleUrl}
                className="flex w-full items-center justify-center gap-2.5 rounded-(--sf-border-radius) border border-(--sf-border-strong) bg-(--sf-background) py-3 text-sm font-medium hover:bg-(--sf-muted) transition-colors"
            >
                <GoogleMark />
                Continue with Google
            </a>

            <div className="flex items-center gap-3 text-xs text-(--sf-foreground-subtle)">
                <span className="h-px flex-1 bg-(--sf-border)" />
                or use your email
                <span className="h-px flex-1 bg-(--sf-border)" />
            </div>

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
                        placeholder="you@example.com"
                        className={FIELD}
                    />
                </div>

                {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}

                <button type="submit" disabled={busy} className={PRIMARY}>
                    {busy ? 'Sending…' : 'Email me a code'}
                </button>
            </form>

            <p className="text-center text-xs leading-relaxed text-(--sf-foreground-subtle)">
                New to Reach? One account works in every Reach store. We&apos;ll set it up the first time you sign in.
            </p>
        </div>
    )
}
