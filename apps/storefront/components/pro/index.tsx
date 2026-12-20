// components/pro/index.tsx
'use client'

import { useParams } from 'next/navigation'
import { planAllowsRequired, planPriceLine, type Plan } from '@mcloud/merchant/plans'
import { buttonClass } from '@mcloud/ui/kit/button'
import { FeatureGate } from '@mcloud/ui/kit/feature-gate'
import { webUrl } from '@/lib/host'
import { reachLinks } from '@/lib/reach-links'

// Plans are bought from the org wallet in org Billing on the platform site; there is no app-store
// or in-app purchase. Every upgrade prompt in store settings links there.
export function usePlansHref(): string {
    const { orgSlug, storeSlug } = useParams<{ orgSlug?: string; storeSlug?: string }>()
    if (!orgSlug) return webUrl('/org')
    return reachLinks(orgSlug, storeSlug).billing
}

const PLAN_NAME = { hobby: 'Hobby', pro: 'Pro' } as const

// ─── ProGateInline ────────────────────────────────────────────────────────────

/**
 * Renders `children` when the store's plan includes the feature; otherwise says which plan does
 * and links to org Billing. Pass `plan` (preferred) or the legacy `isPro`.
 */
export function ProGateInline({
    isPro, plan, requires = 'hobby', feature, description, children,
}: {
    isPro?: boolean
    plan?: Plan
    requires?: 'hobby' | 'pro'
    feature: string
    description?: string
    children?: React.ReactNode
}) {
    const plansHref = usePlansHref()
    const unlocked = plan !== undefined ? planAllowsRequired(plan, requires) : !!isPro
    if (unlocked) return <>{children}</>

    return (
        <FeatureGate
            icon="workspace_premium"
            title={feature}
            // Say what it costs where the owner meets the lock, not only on the Billing page.
            description={`${description ?? `Available on the ${PLAN_NAME[requires]} plan and higher.`} ${planPriceLine(requires)}`}
            action={<a href={plansHref} className={buttonClass('primary', 'sm')}>See plans</a>}
        />
    )
}
