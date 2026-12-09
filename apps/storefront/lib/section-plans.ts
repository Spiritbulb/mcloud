// Which sections and layouts need a paid plan, and what follows from it. Pure and client-safe:
// the Editor marks and checks with it, updatePageSections refuses with it, renderPage draws the
// free form for visitors with it. The marks themselves live in the registry (lib/sections.ts):
// a section's `plan`, and a select option's `plan` and `fallback`.
//
// The rule (spec 2026-12-08): anyone may TRY a paid thing in the Editor; Save refuses only what
// is new above the plan compared with the saved page; visitors on a lower plan see a free form.
import type { PaidPlan, SettingField } from '@mcloud/verticals'
import { planAllowsRequired, type Plan } from '@mcloud/merchant/plans'

export type PlanSection = { type: string; settings?: Record<string, unknown> }
export type PlanRegistry = Record<string, { label: string; plan?: PaidPlan; schema?: readonly SettingField[] }>

export const PLAN_NAMES: Record<PaidPlan, string> = { hobby: 'Hobby', pro: 'Pro' }

export type PaidFeature = { key: string; plan: PaidPlan; label: string }

/** The paid things this section uses: the section itself, and each chosen paid option. */
export function paidFeatures(section: PlanSection, registry: PlanRegistry): PaidFeature[] {
    const def = registry[section.type]
    if (!def) return []
    const out: PaidFeature[] = []
    if (def.plan) out.push({ key: `type:${section.type}`, plan: def.plan, label: def.label })
    for (const f of def.schema ?? []) {
        if (f.type !== 'select') continue
        const value = section.settings?.[f.id]
        const option = f.options.find((o) => o.value === value)
        if (option?.plan) out.push({ key: `${section.type}.${f.id}:${option.value}`, plan: option.plan, label: option.label })
    }
    return out
}

const above = (plan: Plan, f: PaidFeature) => !planAllowsRequired(plan, f.plan)

/**
 * The first paid thing `next` adds above `plan` compared with `stored`, or null. Counted as a
 * multiset, so saved paid sections can stay, move or go, and a duplicate of one is new.
 */
export function newOverPlan(
    next: readonly PlanSection[],
    stored: readonly PlanSection[],
    plan: Plan,
    registry: PlanRegistry,
): { plan: PaidPlan; label: string } | null {
    const have = new Map<string, number>()
    for (const s of stored) {
        for (const f of paidFeatures(s, registry)) if (above(plan, f)) have.set(f.key, (have.get(f.key) ?? 0) + 1)
    }
    for (const s of next) {
        for (const f of paidFeatures(s, registry)) {
            if (!above(plan, f)) continue
            const left = have.get(f.key) ?? 0
            if (left === 0) return { plan: f.plan, label: f.label }
            have.set(f.key, left - 1)
        }
    }
    return null
}

/**
 * The section as a visitor on `plan` sees it: null for a section above the plan, otherwise each
 * paid option above the plan swapped for its fallback (else the field's default). Never throws.
 */
export function forVisitors<T extends PlanSection>(section: T, plan: Plan, registry: PlanRegistry): T | null {
    const def = registry[section.type]
    if (!def) return section
    if (def.plan && !planAllowsRequired(plan, def.plan)) return null
    let settings = section.settings
    for (const f of def.schema ?? []) {
        if (f.type !== 'select') continue
        const option = f.options.find((o) => o.value === settings?.[f.id])
        if (!option?.plan || planAllowsRequired(plan, option.plan)) continue
        settings = { ...settings, [f.id]: option.fallback ?? f.default }
    }
    return settings === section.settings ? section : { ...section, settings }
}

/** The Editor preview's note on a paid thing above the plan, or null. Our own copy only. */
export function planNote(section: PlanSection, plan: Plan, registry: PlanRegistry): string | null {
    const def = registry[section.type]
    if (!def) return null
    if (def.plan && !planAllowsRequired(plan, def.plan)) {
        return `${def.label} needs the ${PLAN_NAMES[def.plan]} plan. Visitors do not see this section until you upgrade.`
    }
    for (const f of def.schema ?? []) {
        if (f.type !== 'select') continue
        const option = f.options.find((o) => o.value === section.settings?.[f.id])
        if (!option?.plan || planAllowsRequired(plan, option.plan)) continue
        const instead = f.options.find((o) => o.value === (option.fallback ?? f.default))
        return `${option.label} needs the ${PLAN_NAMES[option.plan]} plan. Visitors see ${instead?.label ?? 'the free layout'} until you upgrade.`
    }
    return null
}

/** The message Save shows when it refuses. */
export function refusalMessage(r: { plan: PaidPlan; label: string }): string {
    return `${r.label} needs the ${PLAN_NAMES[r.plan]} plan. Upgrade in Billing to publish it, or remove it to save your other changes.`
}
