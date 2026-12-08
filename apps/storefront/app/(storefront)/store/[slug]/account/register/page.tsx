// app/(storefront)/store/[slug]/account/register/page.tsx
'use client'

import { useState } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useStoreHref } from '@/contexts/StoreContext'
import { useSearchParam } from '@/hooks/useSearchParam'
import Link from 'next/link'
import { VerifyEmailCode } from '@/components/store/VerifyEmailCode'

export default function RegisterPage() {
    const href = useStoreHref()
    const { signUp } = useCustomerAuth()

    const [email, setEmail] = useState('')
    // Keep a pending return path when switching between the sign-in and register forms.
    const next = useSearchParam('next')
    const [password, setPassword] = useState('')
    const [confirm, setConfirm] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [done, setDone] = useState(false)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (password !== confirm) return setError('Passwords do not match')
        setLoading(true)
        setError(null)

        // Only used if the email template still sends a link instead of the code: back to this
        // store's sign-in, keeping a pending return path.
        const back = `${window.location.origin}${href('/account/login')}${next ? `?next=${encodeURIComponent(next)}` : ''}`
        const { error } = await signUp(email, password, back)
        if (error) {
            setError(error.message)
            setLoading(false)
        } else {
            setLoading(false)
            setDone(true)
        }
    }

    if (done) return <VerifyEmailCode email={email} onBack={() => setDone(false)} />

    return (
        <div className="min-h-screen flex items-center justify-center px-4">
            <div className="w-full max-w-sm space-y-8">
                <div className="space-y-1">
                    <h1 className="text-2xl font-light tracking-tight">Create account</h1>
                    <p className="text-sm text-(--sf-foreground-subtle)">Track orders and save favourites</p>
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
                            minLength={6}
                            autoComplete="new-password"
                            className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-sm transition-colors bg-transparent"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium">Confirm password</label>
                        <input
                            type="password"
                            value={confirm}
                            onChange={e => setConfirm(e.target.value)}
                            required
                            autoComplete="new-password"
                            className="w-full border-b border-(--sf-border-strong) focus:border-(--sf-foreground) outline-none py-2 text-sm transition-colors bg-transparent"
                        />
                    </div>

                    {error && <p className="text-sm text-(--sf-danger)">{error}</p>}

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-(--sf-primary) text-(--sf-on-primary) py-2.5 text-sm tracking-wide hover:opacity-80 transition-colors disabled:opacity-40 mt-2"
                    >
                        {loading ? 'Creating account…' : 'Create account'}
                    </button>
                </form>

                <p className="text-center text-sm text-(--sf-foreground-subtle)">
                    Already have an account?{' '}
                    <Link href={`${href('/account/login')}${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="text-(--sf-foreground) underline underline-offset-4">
                        Sign in
                    </Link>
                </p>
            </div>
        </div>
    )
}