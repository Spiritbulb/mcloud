// app/(storefront)/store/[slug]/account/layout.tsx
'use client'

import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useStoreHref } from '@/contexts/StoreContext'
import { useRouter, usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { sanitizeRelativePath } from '@mcloud/auth/routes'

const PUBLIC_PATHS = ['/login', '/register']

// Where sign-in should return to (e.g. the order page that asked for it), if the link carried one.
// Read from the URL directly: useSearchParams would force a Suspense boundary on a static page.
function returnTarget(): string | null {
    const next = sanitizeRelativePath(new URLSearchParams(window.location.search).get('next'), '')
    return next || null
}

export default function AccountLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const { user, loading } = useCustomerAuth()
    const href = useStoreHref()
    const router = useRouter()
    const pathname = usePathname()
    const isPublicPath = PUBLIC_PATHS.some(p => pathname.endsWith(p))

    useEffect(() => {
        if (loading) return
        if (!user && !isPublicPath) router.replace(href('/account/login'))
        if (user && isPublicPath) router.replace(returnTarget() ?? href('/account/dashboard'))
    }, [user, loading, isPublicPath, href, router])

    if (loading) return (
        <div className="min-h-screen flex items-center justify-center">
            <div className="h-7 w-7 rounded-full border-2 border-(--sf-foreground) border-t-transparent animate-spin" />
        </div>
    )

    // Don't flash protected content before redirect fires
    if (!user && !isPublicPath) return null

    return <>{children}</>
}