// The Store page's rows: everything that isn't one of the five places, in the Reach app's sections, each saying what
// it is. Values only from the store row the layout already loaded, so the page costs no extra queries.
import type { Plan } from '@mcloud/merchant/plans'
import type { ShellNavItem, ShellNavSection } from '@mcloud/ui/kit/nav-logic'

export type StoreRow = ShellNavItem & { subtitle?: string; value?: string }
export type StoreSection = { id: string; caption: string; rows: StoreRow[] }

const SUBTITLES: Record<string, string> = {
    reach: 'Your listing on the Reach marketplace',
    brand: 'Name, logo and icon',
    editor: 'Pages, sections and theme',
    blog: 'Posts on your storefront',
    visit: 'Open your storefront',
    services: 'What customers can book',
    customers: 'People who bought from you',
    reviews: 'What customers say',
    signups: 'Emails and WhatsApp numbers for your list',
    logistics: 'How orders reach customers',
    tracking: 'Where deliveries are',
    analytics: 'Sales and visitors',
    members: 'Let your team run the store',
    general: 'Contact, currency and store details',
    integrations: 'Payments, notifications and socials',
}

const PLAN_NAME: Record<Plan, string> = { free: 'Free', hobby: 'Hobby', pro: 'Pro' }

export function storeRows(sections: readonly ShellNavSection[], facts: { domain: string | null; plan: Plan }): StoreSection[] {
    const values: Record<string, string> = { domain: facts.domain || 'Not set', billing: PLAN_NAME[facts.plan] }
    return sections.map((s) => ({
        id: s.id,
        caption: s.label ?? '',
        rows: s.items.map((item) => ({ ...item, value: values[item.id], subtitle: values[item.id] ? undefined : SUBTITLES[item.id] })),
    }))
}
