'use client'

// "Open on live site" / "Open on staging" for platform admins: the same path and query on the
// other deployment. With `checkAdmin`, it asks the server first and renders nothing for anyone
// who is not a platform admin (used in the static staging bar, which cannot read the session).

import { Suspense, useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { siteUrl, type Site } from '@/lib/site-switch'

const LABEL: Record<Site, string> = { live: 'Open on live site', staging: 'Open on staging' }

function SwitchAnchor({ target, className }: { target: Site; className?: string }) {
    const pathname = usePathname()
    const search = useSearchParams().toString()
    return (
        <a href={siteUrl(target, `${pathname}${search ? `?${search}` : ''}`)} className={className}>
            {LABEL[target]}
        </a>
    )
}

function AdminOnly({ children }: { children: React.ReactNode }) {
    const [admin, setAdmin] = useState(false)
    useEffect(() => {
        let alive = true
        fetch('/api/account/site-switch', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : { admin: false }))
            .then((d: { admin?: boolean }) => { if (alive) setAdmin(d.admin === true) })
            .catch(() => {})
        return () => { alive = false }
    }, [])
    return admin ? <>{children}</> : null
}

export function SiteSwitchLink({
    target,
    className,
    checkAdmin = false,
}: {
    target: Site
    className?: string
    checkAdmin?: boolean
}) {
    const link = (
        <Suspense fallback={null}>
            <SwitchAnchor target={target} className={className} />
        </Suspense>
    )
    return checkAdmin ? <AdminOnly>{link}</AdminOnly> : link
}
