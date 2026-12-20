'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useStoreContext } from '@/contexts/StoreContext'
import { ReachIcon } from '@/components/reach-logo'
import { cleanCode, isCodeReady } from '@/lib/signup-code-logic'
import { TERMS_TICK_KEY, shouldAutoAccept, tickFlagFresh, tickFlagValue } from '@/lib/shopper-terms-tick-logic'

const FIELD = 'w-full rounded-(--sf-border-radius) border border-(--sf-border-strong) bg-(--sf-background) px-3 py-2.5 text-sm outline-none transition-colors focus:border-(--sf-foreground)'
const PRIMARY = 'w-full rounded-(--sf-border-radius) bg-(--sf-primary) text-(--sf-on-primary) py-3 text-sm font-medium tracking-wide hover:opacity-90 transition-opacity disabled:opacity-40'
const LINK = 'underline underline-offset-4 hover:text-(--sf-foreground) disabled:opacity-40'

export const TERMS_URL = 'https://www.spiritb.uk/terms'

// Same-origin, so a custom-domain sign-in is tied to this browser before it leaves for Google.
const googleHref = (target: string) => `/api/shopper/start?return=${encodeURIComponent(target)}`
const noSubscribe = () => () => {}
const currentHref = () => window.location.href

// The tick crosses the Google round trip in sessionStorage: written only as the shopper leaves for
// Google, removed the moment it is read back, and ignored once stale, so it never carries over to the
// next person on a shared device.
const takeTick = () => {
    try {
        const raw = sessionStorage.getItem(TERMS_TICK_KEY)
        sessionStorage.removeItem(TERMS_TICK_KEY)
        return tickFlagFresh(raw, Date.now())
    } catch { return false }
}
const leaveTickForGoogle = () => {
    try { sessionStorage.setItem(TERMS_TICK_KEY, tickFlagValue(Date.now())) } catch { /* storage blocked */ }
}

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

type Variant = 'page' | 'checkout'

// The sign-in page carries the Reach icon and names the store; checkout stays in the store's voice.
function Header({ variant, title, subtitle }: { variant: Variant; title: string; subtitle?: string }) {
    if (variant === 'checkout') {
        return <h2 className="text-lg font-medium tracking-tight text-(--sf-heading)">{title}</h2>
    }
    return (
        <div className="space-y-3 text-center">
            <ReachIcon className="mx-auto h-8 w-8 text-(--sf-foreground)" />
            <div className="space-y-1">
                <h2 className="text-xl font-medium tracking-tight text-(--sf-heading)">{title}</h2>
                {subtitle && <p className="text-sm text-(--sf-foreground-subtle)">{subtitle}</p>}
            </div>
        </div>
    )
}

// The one line of consent under the form. Required before Google or the email code.
function TermsTick({ checked, onChange, nudge }: { checked: boolean; onChange: (v: boolean) => void; nudge: boolean }) {
    return (
        <label className={`flex items-start gap-2.5 text-xs leading-relaxed cursor-pointer ${nudge ? 'text-(--sf-danger)' : 'text-(--sf-foreground-subtle)'}`}>
            <input
                type="checkbox"
                checked={checked}
                onChange={e => onChange(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-(--sf-primary)"
            />
            <span>
                I accept Spiritbulb&apos;s{' '}
                <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    terms of service
                </a>{' '}
                and allow Reach to create and manage my account for this store and other stores in the marketplace.
            </span>
        </label>
    )
}

// Sign in or create a Reach account in one step: Google, or an emailed code typed in place. No passwords.
// The terms tick sits under the form; once sign-in completes and the server says this identity still
// needs the terms, the panel records acceptance itself. Only a session from before the tick existed
// lands on the compact fallback (tick + Continue). The caller reacts to `user` (or to onSignedIn).
export function ShopperSignIn({ returnTo, onSignedIn, variant = 'page' }: { returnTo?: string; onSignedIn?: () => void; variant?: Variant }) {
    const { sendCode, verifyCode, pendingTerms, acceptTerms, signOut } = useCustomerAuth()
    const { name } = useStoreContext()
    const [email, setEmail] = useState('')
    const [code, setCode] = useState('')
    const [step, setStep] = useState<'email' | 'code'>('email')
    // `ticked` is the tick given before signing in (it auto-accepts); `laterTick` is the fallback's own.
    const [ticked, setTicked] = useState(false)
    const [laterTick, setLaterTick] = useState(false)
    const [nudge, setNudge] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const accepting = useRef(false)

    // Without a returnTo the shopper comes back to the page they are on. The server (and hydration)
    // has no location, so the href is filled in on the client right after mount.
    const here = useSyncExternalStore(noSubscribe, currentHref, () => null)
    const googleUrl = googleHref(returnTo ?? here ?? '/')

    // Back from Google: the tick given just before leaving counts (read once, then gone).
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the tick carried across the Google round trip
        if (takeTick()) setTicked(true)
    }, [])

    // Signed in but the terms not yet recorded, with the box ticked: record it, no extra step.
    useEffect(() => {
        if (!shouldAutoAccept({ pendingTerms: !!pendingTerms, ticked }) || accepting.current) return
        accepting.current = true
        void acceptTerms().then(({ error }) => {
            accepting.current = false
            if (error) setError(error)
            else onSignedIn?.()
        })
    }, [pendingTerms, ticked, acceptTerms, onSignedIn])

    const setTick = (v: boolean) => {
        setTicked(v)
        if (v) setNudge(false)
    }

    const needTick = () => {
        if (ticked) return false
        setNudge(true)
        return true
    }

    const handleEmail = async (e: React.FormEvent) => {
        e.preventDefault()
        if (needTick()) return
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
        // A first sign-in is finished by the auto-accept effect; a returning shopper is done now.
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

    const handleLaterAccept = async () => {
        if (!laterTick) return setNudge(true)
        setBusy(true)
        setError(null)
        const { error } = await acceptTerms()
        setBusy(false)
        if (error) return setError(error)
        onSignedIn?.()
    }

    const useDifferentEmail = () => {
        setStep('email')
        setCode('')
        setError(null)
        setNotice(null)
    }

    // Ticked before signing in: the effect above is recording it.
    if (pendingTerms && ticked && !error) {
        return (
            <div className="flex items-center justify-center gap-3 py-10 text-sm text-(--sf-foreground-subtle)" role="status">
                <span className="h-5 w-5 rounded-full border-2 border-(--sf-foreground) border-t-transparent animate-spin" />
                Signing you in…
            </div>
        )
    }

    // A session from before the tick existed: ask once, compactly.
    if (pendingTerms) {
        return (
            <div className="space-y-5">
                <Header variant={variant} title="One more thing" subtitle={variant === 'page' ? 'Your Reach account works in every Reach store.' : undefined} />
                <p className="text-sm text-(--sf-foreground-subtle)">
                    Signed in as <strong className="font-medium text-(--sf-foreground) break-all">{pendingTerms.email}</strong>
                </p>
                <TermsTick checked={laterTick} onChange={v => { setLaterTick(v); if (v) setNudge(false) }} nudge={nudge} />
                {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}
                <button type="button" onClick={handleLaterAccept} disabled={busy} className={PRIMARY}>
                    {busy ? 'Saving…' : 'Continue'}
                </button>
                <p className="text-sm text-(--sf-foreground-subtle)">
                    Not you?{' '}
                    <button type="button" data-variant="link" onClick={() => void signOut()} className={LINK}>Sign out</button>
                </p>
            </div>
        )
    }

    if (step === 'code') {
        return (
            <form onSubmit={handleCode} className="space-y-5">
                <Header variant={variant} title="Check your email" />
                <p className={`text-sm text-(--sf-foreground-subtle) ${variant === 'page' ? 'text-center' : ''}`}>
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
        <div className="space-y-5">
            {variant === 'checkout'
                ? <Header variant="checkout" title="You'll need to sign in to check out" />
                : <Header variant="page" title="Sign in with your Reach account" subtitle={name ? `to continue to ${name}` : undefined} />}

            <a
                href={googleUrl}
                onClick={e => { if (needTick()) e.preventDefault(); else leaveTickForGoogle() }}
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

            <TermsTick checked={ticked} onChange={setTick} nudge={nudge} />
        </div>
    )
}
