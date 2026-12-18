// app/(storefront)/store/[slug]/account/login/page.tsx
'use client'

import { ShopperSignIn } from '@/components/store/ShopperSignIn'

// One page for new and returning shoppers: the panel signs in to (or creates) their Reach account,
// then asks once for the Reach terms. Once `user` is set the account layout moves them on (to ?next,
// else the dashboard).
export default function LoginPage() {
    return (
        <div className="min-h-screen flex items-start justify-center px-4 py-12 sm:py-20">
            <div className="w-full max-w-md rounded-(--sf-border-radius) border border-(--sf-border) bg-(--sf-background) p-6 shadow-sm sm:p-10">
                <ShopperSignIn />
            </div>
        </div>
    )
}
