// The Overview's "Get your store ready" checklist. Each step's done state is derived from the
// store's own data, never stored; only "hidden" and "link copied" live in
// stores.settings.setup_checklist. All the checklist copy is here so it can be edited in one place.
// Tested in setup-checklist-logic.test.ts.

import { helpPath } from '@/lib/help-links'

/** Flags in stores.settings.setup_checklist. `first_order_seen`: Home's first-order banner was opened. */
export type ChecklistState = { hidden?: boolean; link_shared?: boolean; first_order_seen?: boolean }

export type ChecklistInput = {
    productCount: number
    paymentsEnabled: boolean
    deliveryZoneCount: number
    hasLogo: boolean
    orderCount: number
    linkShared: boolean
}

export type ChecklistStepId = 'product' | 'payments' | 'delivery' | 'logo' | 'share'

export type ChecklistStep = {
    id: ChecklistStepId
    title: string
    description: string
    done: boolean
    /** Optional steps are shown but do not count toward progress. */
    optional: boolean
    /** Settings tab the step links to (the path after /settings/); null for the share step, which copies the link. */
    tab: string | null
    /** Docs page on web that explains the step. */
    docPath: string
}

const SHOP_GUIDE = '/docs/guides/start-an-online-shop-in-kenya'

function doc(tab: string): string {
    const path = helpPath(tab)
    if (!path) throw new Error(`No doc for settings tab "${tab}"`)
    return path
}

export function checklistSteps(input: ChecklistInput): ChecklistStep[] {
    return [
        {
            id: 'product',
            title: 'Add a product',
            description: 'Give customers something to buy. A name, a price and a photo are enough.',
            done: input.productCount > 0,
            optional: false,
            tab: 'products',
            docPath: doc('products'),
        },
        {
            id: 'payments',
            title: 'Set up payments',
            description: 'Connect M-Pesa or PayPal so customers can pay you. Takes about 2 minutes.',
            done: input.paymentsEnabled,
            optional: false,
            tab: 'integrations/payments',
            docPath: doc('payments'),
        },
        {
            id: 'delivery',
            title: 'Set delivery zones',
            description: 'Say where you deliver and what it costs.',
            done: input.deliveryZoneCount > 0,
            optional: false,
            tab: 'logistics',
            docPath: doc('logistics'),
        },
        {
            id: 'logo',
            title: 'Add your logo',
            description: 'Put your brand at the top of every page.',
            done: input.hasLogo,
            optional: false,
            tab: 'brand',
            docPath: doc('brand'),
        },
        {
            id: 'share',
            title: 'Share your link',
            description: 'Send your link on WhatsApp, Instagram or wherever your customers are.',
            done: input.orderCount > 0 || input.linkShared,
            optional: false,
            tab: null,
            docPath: SHOP_GUIDE,
        },
    ]
}

export function checklistProgress(steps: ChecklistStep[]): { done: number; total: number; complete: boolean } {
    const counted = steps.filter((s) => !s.optional)
    const done = counted.filter((s) => s.done).length
    return { done, total: counted.length, complete: done === counted.length }
}

/** The stored checklist flags from a whole `stores.settings` value. */
export function readChecklistState(settings: unknown): ChecklistState {
    return parseChecklistState((settings as Record<string, unknown> | null)?.setup_checklist)
}

/**
 * The flags object itself (`settings.setup_checklist`, which is what the overview returns), reading
 * only `true` booleans so stray values never hide the checklist.
 */
export function parseChecklistState(raw: unknown): ChecklistState {
    if (!raw || typeof raw !== 'object') return {}
    const r = raw as Record<string, unknown>
    const state: ChecklistState = {}
    if (r.hidden === true) state.hidden = true
    if (r.link_shared === true) state.link_shared = true
    if (r.first_order_seen === true) state.first_order_seen = true
    return state
}

/** `settings` with `patch` merged into setup_checklist; every other key is kept. */
export function mergeChecklistState(settings: unknown, patch: ChecklistState): Record<string, unknown> {
    const base = settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {}
    return { ...base, setup_checklist: { ...readChecklistState(base), ...readChecklistState({ setup_checklist: patch }) } }
}

/** Screen-reader text for a step: its status, and link names that say which step they act on. */
export function stepLabels(step: ChecklistStep): { status: 'Done' | 'To do'; start: string; learn: string } {
    return {
        status: step.done ? 'Done' : 'To do',
        start: `Start: ${step.title}`,
        learn: `Learn how: ${step.title} (opens in a new tab)`,
    }
}

/** Runs a checklist save; resolves to an error message, or null when it saved. Never rejects. */
export async function runChecklistSave(save: () => Promise<{ ok: true } | { ok: false; error: string }>): Promise<string | null> {
    try {
        const res = await save()
        return res.ok ? null : res.error
    } catch {
        return 'Could not save. Check your connection and try again.'
    }
}
