// Pure helpers for the Brand page: what to save, whether anything changed, and the
// colour and font summary. Colours, fonts and layout are edited in the Editor, not here.

import { logoSizeFrom, type LogoSize } from '@/lib/brand'
import { PALETTE_KEYS } from '@/lib/color-logic'
import { effectiveColorSystem } from '@/lib/color-legacy-logic'

export type BrandDraft = {
    logoUrl: string
    logoPath: string
    logoDarkUrl: string
    logoDarkPath: string
    logoSize: LogoSize
    iconUrl: string
    iconPath: string
}

const FIELDS: (keyof BrandDraft)[] = ['logoUrl', 'logoPath', 'logoDarkUrl', 'logoDarkPath', 'logoSize', 'iconUrl', 'iconPath']

export function isBrandDirty(a: BrandDraft, b: BrandDraft): boolean {
    return FIELDS.some((k) => a[k] !== b[k])
}

/** The draft the page starts from, out of the store row's columns and its settings. */
export function draftFromStore(
    store: { logo_url: string | null; icon_url: string | null },
    settings: Record<string, unknown>,
): BrandDraft {
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    return {
        logoUrl: store.logo_url ?? '',
        logoPath: str(settings.logoPath),
        logoDarkUrl: str(settings.logoDarkUrl),
        logoDarkPath: str(settings.logoDarkPath),
        logoSize: logoSizeFrom(settings),
        iconUrl: store.icon_url ?? '',
        iconPath: str(settings.iconPath),
    }
}

/**
 * Column writes for `stores`, plus the keys to MERGE into stores.settings (patchStoreSettings),
 * so a hero or gallery change saved from the Editor meanwhile is not overwritten with a stale copy.
 * Cleared values are null: a merge cannot express "delete this key", and readers treat null as unset.
 */
export function brandPatch(d: BrandDraft) {
    return {
        columns: { logo_url: d.logoUrl || null, icon_url: d.iconUrl || null },
        settings: {
            logoPath: d.logoPath || null,
            logoDarkUrl: d.logoDarkUrl || null,
            logoDarkPath: d.logoDarkPath || null,
            logoSize: d.logoSize,
            iconPath: d.iconPath || null,
        },
    }
}

export type ThemeSummary = {
    swatches: { label: string; color: string }[]
    headingFont: string
    bodyFont: string
}

const PALETTE_LABELS = { light: 'Light', soft: 'Soft', accent: 'Accent', dark: 'Dark', ink: 'Ink' } as const

/**
 * The palette and fonts for the read-only summary. The palette is the store's colour system
 * (saved, or its old colours converted with `colorMode`), so every swatch is a validated hex.
 */
export function themeSummary(theme: Record<string, unknown> | null | undefined, colorMode?: string | null): ThemeSummary {
    const t = theme ?? {}
    const font = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim() : fallback)
    const { palette } = effectiveColorSystem(t, colorMode)
    return {
        swatches: PALETTE_KEYS.map((k) => ({ label: PALETTE_LABELS[k], color: palette[k] })),
        headingFont: font(t.heading_font, 'Playfair Display'),
        bodyFont: font(t.body_font, 'Inter'),
    }
}
