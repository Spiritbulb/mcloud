// app/(storefront)/store/[slug]/account/login/page.tsx
'use client'

import { useState } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useStoreHref } from '@/contexts/StoreContext'
import { useSearchParam } from '@/hooks/useSearchParam'
import Link from 'next/link'
import { VerifyEmailCode } from '@/components/store/VerifyEmailCode'
import { isEmailNotConfirmed } from '@/lib/signup-code-logic'

export default function LoginPage() {
    const href = useStoreHref()
    const { signIn, resendSignupCode } = useCustomerAuth()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    // Signed up but never confirmed: ask for the code instead of failing the sign-in.
    const [needsCode, setNeedsCode] = useState(false)
    // Carry a pending return path over to the register link, so switching forms does not lose it.
    const next = useSearchParam('next')

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setError(null)
        const { error } = await signIn(email, password)
        if (error) {
            setLoading(false)
            if (isEmailNotConfirmed(error)) {
                // Send a fresh code; the one from signup may have expired.
                await resendSignupCode(email)
                setNeedsCode(true)
                return
            }
            setError('Invalid email or password')
        }
        // layout's useEffect handles redirect on success
    }

    if (needsCode) return <VerifyEmailCode email={email} onBack={() => setNeedsCode(false)} />

    return (
        <div className="min-h-screen flex items-center justify-center px-4">
            <div className="w-full max-w-sm space-y-8">
                <div className="space-y-1">
                    <h1 className="text-2xl font-light tracking-tight">Sign in</h1>
                    <p className="text-sm text-(--sf-foreground-subtle)">Welcome back</p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium">Email</label>
                        <input
                            type="email"
                            value={email}
                            onChange={e => setEmail(e.target.value)}
                            required
                            autoComplete="email"
                            className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-sm transition-colors bg-transparent"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium">Password</label>
                        <input
                            type="password"
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            required
                            autoComplete="current-password"
                            className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-sm transition-colors bg-transparent"
                        />
                    </div>

                    {error && (
                        <p className="text-sm text-(--sf-danger)">{error}</p>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-(--sf-primary) text-(--sf-on-primary) py-2.5 text-sm tracking-wide hover:opacity-80 transition-colors disabled:opacity-40 mt-2"
                    >
                        {loading ? 'Signing in…' : 'Sign in'}
                    </button>
                </form>

                <p className="text-center text-sm text-(--sf-foreground-subtle)">
                    No account?{' '}
                    <Link href={`${href('/account/register')}${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="text-(--sf-foreground) underline underline-offset-4">
                        Create one
                    </Link>
                </p>
            </div>
        </div>
    )
}