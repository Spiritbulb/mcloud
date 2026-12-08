'use client'

import { useState } from 'react'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Row } from '@mcloud/ui/kit/reach/row'
import { Section } from '@mcloud/ui/kit/reach/section'
import { useOrgContext } from '@mcloud/merchant/org-context'
import { settingsPath } from '../settings-nav-logic'
import type { StoreRow, StoreSection } from './store-page-logic'

function Mark({ row }: { row: StoreRow }) {
    return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={row.image} alt="" width={22} height={22} className={row.imageDark ? 'dark:hidden' : undefined} />
            {row.imageDark && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.imageDark} alt="" width={22} height={22} className="hidden dark:block" />
            )}
        </span>
    )
}

function Title({ row }: { row: StoreRow }) {
    return (
        <span className="inline-flex items-center gap-2">
            {row.label}
            {row.badge && <span className="rounded bg-muted px-1.5 py-px text-[0.75rem] font-medium text-muted-foreground">{row.badge}</span>}
        </span>
    )
}

export default function StorePageClient({ sections, orgSlug, currentSlug, allStores }: {
    sections: StoreSection[]
    orgSlug: string
    currentSlug: string
    allStores: string
}) {
    const { stores, orgSlug: ctxOrgSlug } = useOrgContext()
    const [switching, setSwitching] = useState(false)
    const others = stores.filter((s) => s.slug !== currentSlug)

    return (
        <div className="space-y-8">
            <PageHeader title="Store" />
            {sections.map((s) => (
                <Section key={s.id} caption={s.caption}>
                    {s.rows.map((row) => (
                        <Row
                            key={row.id}
                            icon={row.icon}
                            leading={row.image ? <Mark row={row} /> : undefined}
                            title={<Title row={row} />}
                            subtitle={row.subtitle}
                            value={row.value}
                            href={row.href}
                            external={row.external}
                        />
                    ))}
                </Section>
            ))}
            <Section caption="Your stores">
                {others.length > 0 && (
                    <Row icon="swap_horiz" title="Switch store" subtitle={`${others.length + 1} stores`} expanded={switching} onClick={() => setSwitching((v) => !v)} />
                )}
                {switching && others.map((s) => (
                    <Row
                        key={s.slug}
                        leading={s.icon_url ?? s.logo_url
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={(s.icon_url ?? s.logo_url)!} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                            : undefined}
                        icon="storefront"
                        title={s.name}
                        href={settingsPath(ctxOrgSlug ?? orgSlug, s.slug)}
                    />
                ))}
                <Row icon="store" title="All stores" subtitle="Add a store or open another" href={allStores} />
            </Section>
        </div>
    )
}
