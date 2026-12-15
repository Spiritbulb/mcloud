// Every link from the Reach store dashboard out to apps/web (the org, billing, sign-in) and to
// help pages, in one place. The org belongs to Spiritbulb, above Reach and MCloud; when Reach gets
// its own billing or help pages, repoint them here and every caller follows.
import { webUrl } from './host'

export type ReachLinks = {
    org: string
    allStores: string
    billing: string
    signIn: string
    signOut: string
    docs: string
    changelog: string
    status: string
    support: string
    contact: string
    /** The Reach seller app (where Reach orders are delivered and marked). */
    reachApp: string
}

/**
 * Pass the store's slug where there is one: Billing then opens with that store first and
 * highlighted, so an owner with several stores does not have to find its row.
 */
export function reachLinks(orgSlug: string, storeSlug?: string): ReachLinks {
    const org = `/org/${encodeURIComponent(orgSlug)}`
    const store = storeSlug ? `?store=${encodeURIComponent(storeSlug)}` : ''
    return {
        org: webUrl(org),
        allStores: webUrl(`${org}/stores`),
        billing: webUrl(`${org}/billing${store}`),
        signIn: webUrl('/auth/login'),
        signOut: webUrl('/auth/logout'),
        docs: 'https://mcloud.co.ke/docs',
        changelog: 'https://mcloud.co.ke/changelog',
        status: 'https://status.mcloud.co.ke',
        support: 'https://mcloud.co.ke/support',
        contact: 'https://mcloud.co.ke/contact',
        reachApp: 'https://play.google.com/store/apps/details?id=app.spiritb.reach',
    }
}
