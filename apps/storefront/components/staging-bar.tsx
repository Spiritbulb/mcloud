// Shown on every page of the staging storefront (NEXT_PUBLIC_DEPLOY_ENV=staging) so nobody
// mistakes it for the live site, as web does. Not fixed: it pushes the page down. Inline styles,
// because the public store layout does not load the Tailwind theme the other layouts do.
import { isStaging } from '@mcloud/merchant/deploy-env'

export function StagingBar() {
    if (!isStaging()) return null
    return (
        <div
            role="note"
            style={{
                width: '100%',
                background: '#fbbf24',
                color: '#000',
                padding: '4px 16px',
                textAlign: 'center',
                fontSize: 12,
                fontWeight: 600,
                fontFamily: 'system-ui, sans-serif',
            }}
        >
            Staging: not the live site
        </div>
    )
}
