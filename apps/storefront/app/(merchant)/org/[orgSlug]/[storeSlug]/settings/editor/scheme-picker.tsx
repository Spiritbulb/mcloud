'use client'

import { cn } from '@mcloud/ui/utils'
import { readabilityIssues, resolveScheme, type ColorSystem } from '@/lib/color-logic'

/**
 * A scheme as the merchant recognises it: its background with sample heading text and a
 * button, not just a name. Every colour comes from resolveScheme, so each is a validated hex.
 */
export function SchemeChip({ system, id, className }: { system: ColorSystem; id: string; className?: string }) {
    const { colors } = resolveScheme(system, id)
    return (
        <span
            aria-hidden
            className={cn('flex h-10 items-center justify-between gap-1.5 rounded border border-black/10 px-2', className)}
            style={{ backgroundColor: colors.background }}
        >
            <span className="text-[0.875rem] font-semibold leading-none" style={{ color: colors.headings }}>Aa</span>
            <span className="h-3 w-6 rounded-sm" style={{ backgroundColor: colors.button }} />
        </span>
    )
}

export function schemeName(system: ColorSystem, id: string): string {
    return system.schemes.find((s) => s.id === id)?.name ?? id
}

/** Does any text in this scheme fall short of the readability targets? */
export function hasReadabilityIssue(system: ColorSystem, id: string): boolean {
    return readabilityIssues(resolveScheme(system, id).colors).length > 0
}

/**
 * Pick a colour scheme. With `defaultId`, the first option is "Default (<name>)" and
 * picking it clears the setting (null), so the thing follows its default again.
 */
export default function SchemePicker({
    label,
    system,
    value,
    defaultId,
    onChange,
}: {
    label: string
    system: ColorSystem
    /** The chosen scheme id, or undefined/empty when unset. An id that no longer exists reads as unset. */
    value: unknown
    defaultId?: string
    onChange: (id: string | null) => void
}) {
    const chosen = typeof value === 'string' && system.schemes.some((s) => s.id === value) ? value : null
    const options: { key: string; id: string; name: string; selected: boolean; pick: string | null }[] = []
    if (defaultId !== undefined) {
        options.push({ key: '__default', id: defaultId, name: `Default (${schemeName(system, defaultId)})`, selected: chosen === null, pick: null })
    }
    for (const s of system.schemes) {
        options.push({ key: s.id, id: s.id, name: s.name, selected: chosen === s.id, pick: s.id })
    }
    return (
        <div>
            <p className="mb-1.5 text-[0.8125rem] font-medium">{label}</p>
            <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1.5">
                {options.map((o) => (
                    <button
                        key={o.key}
                        type="button"
                        role="radio"
                        aria-checked={o.selected}
                        title={o.name}
                        onClick={() => onChange(o.pick)}
                        className={cn(
                            'rounded-md border p-1 text-left transition-colors',
                            o.selected ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/40',
                        )}
                    >
                        <SchemeChip system={system} id={o.id} className={o.pick === null ? 'border-dashed' : undefined} />
                        <span className="mt-1 block truncate text-[0.6875rem] text-muted-foreground">{o.name}</span>
                    </button>
                ))}
            </div>
        </div>
    )
}
