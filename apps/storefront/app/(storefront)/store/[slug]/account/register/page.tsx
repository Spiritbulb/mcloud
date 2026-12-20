// app/(storefront)/store/[slug]/account/register/page.tsx
'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useStoreHref } from '@/contexts/StoreContext'

// There is one sign-in page now; old register links land there, keeping a pending ?next.
export default function RegisterPage() {
    const href = useStoreHref()
    const router = useRouter()

    useEffect(() => {
        const next = new URLSearchParams(window.location.search).get('next')
        router.replace(`${href('/account/login')}${next ? `?next=${encodeURIComponent(next)}` : ''}`)
    }, [href, router])

    return null
}
