'use client'

import { useState } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { cleanCode, codeErrorMessage, isCodeReady, MAX_CODE_LENGTH } from '@/lib/signup-code-logic'

// The step after signing up (or signing in before confirming): the shopper types the code
// from the email. A good code signs them in, and the account layout moves them on.
export function VerifyEmailCode({ email, onBack }: { email: string; onBack: () => void }) {
    const { verifySignupCode, resendSignupCode } = useCustomerAuth()
    const [code, setCode] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [checking, setChecking] = useState(false)
    const [resending, setResending] = useState(false)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!isCodeReady(code)) return setError('Enter the code from the email')
        setChecking(true)
        setError(null)
        setNotice(null)
        const { error } = await verifySignupCode(email, code)
        if (error) {
            setError(codeErrorMessage(error))
            setChecking(false)
        }
        // On success the session changes and the account layout redirects.
    }

    const handleResend = async () => {
        setResending(true)
        setError(null)
        setNotice(null)
        const { error } = await resendSignupCode(email)
        if (error) setError(codeErrorMessage(error))
        else {
            setNotice('New code sent. Use the latest one.')
            setCode('')
        }
        setResending(false)
    }

    return (
        <div className="min-h-screen flex items-center justify-center px-4">
            <div className="w-full max-w-sm space-y-8">
                <div className="space-y-1">
                    <h1 className="text-2xl font-light tracking-tight">Check your email</h1>
                    <p className="text-sm text-(--sf-foreground-subtle)">
                        Enter the code we sent to <strong className="text-(--sf-foreground) break-all">{email}</strong>
                    </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label htmlFor="signup-code" className="text-sm font-medium">Code</label>
                        <input
                            id="signup-code"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            autoFocus
                            value={code}
                            onChange={e => setCode(cleanCode(e.target.value))}
                            maxLength={MAX_CODE_LENGTH + 4}
                            required
                            className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-2xl tracking-[0.4em] font-mono transition-colors bg-transparent"
                        />
                    </div>

                    {error && <p className="text-sm text-(--sf-danger)" role="alert">{error}</p>}
                    {notice && <p className="text-sm text-(--sf-foreground-subtle)" role="status">{notice}</p>}

                    <button
                        type="submit"
                        disabled={checking || !isCodeReady(code)}
                        className="w-full bg-(--sf-primary) text-(--sf-on-primary) py-2.5 text-sm tracking-wide hover:opacity-80 transition-colors disabled:opacity-40 mt-2"
                    >
                        {checking ? 'Checking…' : 'Confirm email'}
                    </button>
                </form>

                <div className="flex items-center justify-between text-sm text-(--sf-foreground-subtle)">
                    <button type="button" onClick={onBack} className="underline underline-offset-4 hover:text-(--sf-foreground)">
                        Use a different email
                    </button>
                    <button
                        type="button"
                        onClick={handleResend}
                        disabled={resending}
                        className="underline underline-offset-4 hover:text-(--sf-foreground) disabled:opacity-40"
                    >
                        {resending ? 'Sending…' : 'Send a new code'}
                    </button>
                </div>
            </div>
        </div>
    )
}
