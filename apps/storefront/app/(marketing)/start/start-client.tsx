'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { Check, Loader2 } from 'lucide-react'
import { storefrontDisplayUrl, storefrontUrl } from '@mcloud/merchant/storefront-url'
import { baseFromName } from '@mcloud/merchant/slug-candidates'
import { launchStore } from './actions'
import { launchProblem } from './onboarding-logic'

export default function StartClient({ firstName }: { firstName: string | null }) {
    const [name, setName] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [done, setDone] = useState<{ orgSlug: string; storeSlug: string } | null>(null)
    const [pending, start] = useTransition()

    const problem = launchProblem({ name })
    const canSubmit = !problem && !pending

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!canSubmit) return
        setError(null)
        start(async () => {
            try {
                const res = await launchStore({ name })
                if (!res.ok) setError(res.error)
                else setDone({ orgSlug: res.orgSlug, storeSlug: res.storeSlug })
            } catch {
                setError('Something went wrong. Please try again.')
            }
        })
    }

    if (done) {
        const base = `/org/${done.orgSlug}/${done.storeSlug}/settings`
        return (
            <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
                <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-5" aria-hidden />
                </div>
                <h1 className="text-3xl font-semibold tracking-tight">Your site is live</h1>
                <p className="mt-2 text-muted-foreground">
                    It&rsquo;s already online at{' '}
                    <a className="font-medium text-foreground underline underline-offset-4" href={storefrontUrl(done.storeSlug)}>
                        {storefrontDisplayUrl(done.storeSlug)}
                    </a>
                    . Three things to do next, in any order:
                </p>
                <ol className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card">
                    <NextStep
                        href={`${base}/products`}
                        title="Add your first product"
                        body="A name, a price and a photo are enough to take an order."
                    />
                    <NextStep href={`${base}/integrations/payments`} title="Add your M-PESA till or paybill" body="So the money lands in your account the moment someone pays." />
                    <NextStep href={`${base}/editor`} title="Make it look like you" body="Your logo, colours and photos, with a live preview." />
                </ol>
                <Link href={base} className="mt-6 inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
                    Go to my dashboard
                </Link>
            </div>
        )
    }

    return (
        <div className="mx-auto max-w-xl px-4 py-12 sm:px-6 sm:py-16">
            <h1 className="text-3xl font-semibold tracking-tight">
                {firstName ? `Welcome, ${firstName}.` : 'Welcome.'} Let&rsquo;s create your site.
            </h1>
            <p className="mt-2 text-muted-foreground">Pick a name. You can change it later.</p>

            <form onSubmit={submit} className="mt-8 space-y-8">
                <div className="space-y-5">
                    <div>
                        <label htmlFor="site-name" className="mb-1.5 block text-sm font-medium">Site name</label>
                        <input
                            id="site-name"
                            value={name}
                            maxLength={60}
                            placeholder="e.g. Wanjiru Crafts"
                            onChange={(e) => setName(e.target.value)}
                            className="h-11 w-full rounded-md border border-border bg-background px-3 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                        />
                    </div>
                    {name.trim() && (
                        <p className="text-sm text-muted-foreground" aria-live="polite">
                            Your address will be{' '}
                            <span className="font-medium text-foreground">{storefrontDisplayUrl(baseFromName(name))}</span>
                            , or with a number added if someone has it already. It stays the same if you rename the site.
                        </p>
                    )}
                </div>

                {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

                <button
                    type="submit"
                    disabled={!canSubmit}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    {pending ? 'Creating your site…' : 'Create my site'}
                </button>
            </form>
        </div>
    )
}

function NextStep({ href, title, body }: { href: string; title: string; body: string }) {
    return (
        <li>
            <Link href={href} className="block p-4 hover:bg-muted">
                <span className="block font-medium">{title}</span>
                <span className="block text-sm text-muted-foreground">{body}</span>
            </Link>
        </li>
    )
}
