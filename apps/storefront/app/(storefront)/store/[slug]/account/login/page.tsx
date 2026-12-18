// app/(storefront)/store/[slug]/account/login/page.tsx
'use client'

import { ShopperSignIn } from '@/components/store/ShopperSignIn'

// One page for new and returning shoppers: the panel signs in or creates the account.
// Once `user` is set the account layout moves them on (to ?next, else the dashboard).
export default function LoginPage() {
    return (
        <div className="min-h-screen flex items-center justify-center px-4">
            <div className="w-full max-w-sm space-y-8">
                <div className="space-y-1">
                    <h1 className="text-2xl font-light tracking-tight">Sign in</h1>
                    <p className="text-sm text-(--sf-foreground-subtle)">New here? We will set up your account the first time.</p>
                </div>

                <ShopperSignIn />
            </div>
        </div>
    )
}
