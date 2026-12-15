'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { updateStoreSettings, patchStoreSettings } from '../actions'
import { settingsPath } from '../settings-nav-logic'
import ImageUpload from '@/components/store/image-upload'
import { isRetiredImageUrl } from '@mcloud/merchant/retired-images'
import { buttonClass } from '@mcloud/ui/kit/button'
import { Field, Select } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { helpFor } from '@/lib/help-links'
import { Panel } from '@mcloud/ui/kit/panel'
import { SaveBar, SaveStatus } from '@mcloud/ui/kit/save-bar'
import { brandPatch, isBrandDirty, themeSummary, type BrandDraft } from './brand-logic'
import { LOGO_SIZES, logoStyle, type LogoSize } from '@/lib/brand'

const SIZE_LABELS: Record<LogoSize, string> = { sm: 'Small', md: 'Medium', lg: 'Large' }
/* eslint-disable @next/next/no-img-element -- merchant uploads on B2; next/image would need the host allow-listed */

function Initials({ name }: { name: string }) {
    return <span className="text-[0.8125rem] font-bold uppercase tracking-widest text-muted-foreground">{name.slice(0, 2)}</span>
}

export default function BrandSettingsPage({
    orgSlug, slug, storeId, name, initial, theme, colorMode, upgrade,
}: {
    orgSlug: string
    slug: string
    storeId: string
    name: string
    initial: BrandDraft
    theme: Record<string, unknown> | null
    /** The old settings.colorMode, frozen: how unsaved colours convert for the summary. */
    colorMode: string | null
    /** The theme update offer (ThemeUpgradePanel), rendered under the header. */
    upgrade?: ReactNode
}) {
    const [saved, setSaved] = useState(initial)
    const [draft, setDraft] = useState(initial)
    const [saving, setSaving] = useState(false)
    const [justSaved, setJustSaved] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const dirty = isBrandDirty(draft, saved)
    const summary = themeSummary(theme, colorMode)
    // Previews skip images on the retired R2 storage (the upload boxes above say to re-upload them).
    const shown = (url: string | null | undefined) => (url && !isRetiredImageUrl(url) ? url : '')
    const iconSrc = shown(draft.iconUrl) || shown(draft.logoUrl)

    const handleSave = async () => {
        setSaving(true)
        setError(null)
        const { columns, settings } = brandPatch(draft)
        // Columns first, then a key-level merge into settings: nothing the Editor saved is overwritten.
        const a = await updateStoreSettings(slug, columns)
        const b = a.error ? a : await patchStoreSettings(slug, settings)
        setSaving(false)
        if (b.error) { setError(b.error); return }
        setSaved(draft)
        setJustSaved(true)
        setTimeout(() => setJustSaved(false), 2500)
    }

    return (
        <div className="space-y-6">
            <PageHeader help={helpFor('brand')} title="Look" description="Your logo and icon. Colours and fonts live in the Editor, next to a live preview." />

            {error && <Notice tone="error">{error}</Notice>}

            {upgrade}

            <Panel title="Logo" description="Shown in your site's header. Any shape works, including wide wordmarks. A PNG or SVG with a transparent background looks best.">
                <div className="grid gap-5 md:grid-cols-2">
                    <div className="space-y-4">
                        <ImageUpload
                            label="Upload logo"
                            value={draft.logoUrl}
                            pathInDb={draft.logoPath}
                            onChange={(url, path) => setDraft((d) => ({ ...d, logoUrl: url, logoPath: path }))}
                            bucket="store-assets"
                            pathPrefix={`${storeId}/logo`}
                            aspectRatio="free"
                        />
                        <Field label="Size in the header" hint="Taller logos get more room; the width follows your logo's shape.">
                            <Select value={draft.logoSize} onChange={(e) => setDraft((d) => ({ ...d, logoSize: e.target.value as LogoSize }))}>
                                {LOGO_SIZES.map((sz) => <option key={sz} value={sz}>{SIZE_LABELS[sz]}</option>)}
                            </Select>
                        </Field>
                        <div className="space-y-2">
                            <ImageUpload
                                label="Logo for dark backgrounds (optional)"
                                value={draft.logoDarkUrl}
                                pathInDb={draft.logoDarkPath}
                                onChange={(url, path) => setDraft((d) => ({ ...d, logoDarkUrl: url, logoDarkPath: path }))}
                                bucket="store-assets"
                                pathPrefix={`${storeId}/logo-dark`}
                                aspectRatio="free"
                            />
                            <p className="text-[0.75rem] text-muted-foreground">Shown on a header in a dark colour scheme, for example a white version of your logo.</p>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <p className="text-[0.75rem] font-medium uppercase tracking-wider text-muted-foreground">Preview</p>
                        {[
                            { label: 'Light', bg: '#ffffff', fg: '#111111', src: shown(draft.logoUrl) },
                            { label: 'Dark', bg: '#111111', fg: '#ffffff', src: shown(draft.logoDarkUrl) || shown(draft.logoUrl) },
                        ].map((s) => (
                            <div key={s.label} className="flex h-14 items-center overflow-hidden rounded-md border border-border px-4" style={{ background: s.bg, color: s.fg }}>
                                {s.src
                                    ? <img src={s.src} alt="" className="w-auto object-contain object-left" style={logoStyle(draft.logoSize)} />
                                    : <span className="text-[0.875rem] font-semibold">{name}</span>}
                            </div>
                        ))}
                        {!draft.logoUrl && <p className="text-[0.75rem] text-muted-foreground">No logo yet, so visitors see your site name.</p>}
                        {draft.logoUrl && !draft.logoDarkUrl && (
                            <p className="text-[0.75rem] text-muted-foreground">On a dark header the same logo is used. If it&apos;s dark, add a light version so it stays visible.</p>
                        )}
                    </div>
                </div>
            </Panel>

            <Panel title="Icon" description="Square, at least 512×512. Used for the browser tab, the home-screen icon and your dashboard. Leave empty to use your logo.">
                <div className="grid gap-5 md:grid-cols-2">
                    <ImageUpload
                        label="Upload icon"
                        value={draft.iconUrl}
                        pathInDb={draft.iconPath}
                        onChange={(url, path) => setDraft((d) => ({ ...d, iconUrl: url, iconPath: path }))}
                        bucket="store-assets"
                        pathPrefix={`${storeId}/icon`}
                        aspectRatio="square"
                    />
                    <div className="space-y-2">
                        <p className="text-[0.75rem] font-medium uppercase tracking-wider text-muted-foreground">Preview</p>
                        <div className="flex items-center gap-2 rounded-t-md border border-border bg-muted px-3 py-2">
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden">
                                {iconSrc ? <img src={iconSrc} alt="" className="h-4 w-4 object-contain" /> : <Icon name="language" size={14} />}
                            </span>
                            <span className="truncate text-[0.75rem]">{name}</span>
                        </div>
                        {!draft.iconUrl && draft.logoUrl && (
                            <p className="text-[0.75rem] text-muted-foreground">No icon yet, so your logo is squeezed into the tab. Wide logos get tiny: add a square icon.</p>
                        )}
                        <div className="flex items-center gap-3">
                            <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl border border-border bg-background">
                                {iconSrc ? <img src={iconSrc} alt="" className="h-full w-full object-contain" /> : <Initials name={name} />}
                            </div>
                            <p className="text-[0.75rem] text-muted-foreground">Home-screen icon</p>
                        </div>
                    </div>
                </div>
            </Panel>

            <Panel
                title="Colours and fonts"
                description="Your palette, colour schemes and fonts are set in the Editor (Theme), so you see changes on your real pages as you make them."
                action={
                    <Link href={settingsPath(orgSlug, slug, 'editor')} className={buttonClass('secondary', 'sm')}>
                        <Icon name="edit_note" size={15} />
                        Edit in Editor
                    </Link>
                }
            >
                <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
                    <div className="flex gap-3">
                        {summary.swatches.map((c) => (
                            <div key={c.label} className="text-center">
                                <span className="block h-9 w-9 rounded-full border border-border" style={{ background: c.color }} />
                                <span className="mt-1 block text-[0.6875rem] text-muted-foreground">{c.label}</span>
                            </div>
                        ))}
                    </div>
                    <div className="text-[0.8125rem] text-muted-foreground">
                        <p><span className="text-foreground">{summary.headingFont}</span> headings</p>
                        <p><span className="text-foreground">{summary.bodyFont}</span> body text</p>
                    </div>
                </div>
            </Panel>

            <SaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => { setDraft(saved); setError(null) }} />
            <SaveStatus saving={false} saved={justSaved && !dirty} />
        </div>
    )
}
