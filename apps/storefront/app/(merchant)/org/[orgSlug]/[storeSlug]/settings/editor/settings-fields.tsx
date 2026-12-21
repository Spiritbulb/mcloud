'use client'

import { useId } from 'react'
import { Field, Select, Switch, TextArea, TextInput } from '@mcloud/ui/kit/form'
import type { SettingField, SettingValues } from '@mcloud/verticals'
import ImageField, { type PickImage } from './image-field'
import ProductPicker from './product-picker'
import SchemePicker from './scheme-picker'
import FontPicker from './font-picker'
import ItemsField from './items-field'
import VideoField from './video-field'
import LayoutTiles from './layout-tiles'
import { LAYOUT_SKETCHES } from './sketch-data'
import type { ColorSystem } from '@/lib/color-logic'
import { planAllowsRequired, type Plan } from '@mcloud/merchant/plans'

const PLAN_NAMES = { hobby: 'Hobby', pro: 'Pro' } as const

/**
 * Renders a form from a schema. The ONE place a SettingField becomes a control:
 * the theme panel and every section panel use it, so adding a configurable field
 * anywhere is a registry change with no admin code.
 *
 * A blank value means "use the default", so the default is shown as the
 * placeholder rather than pre-filled: clearing a box restores it.
 */
export default function SettingsFields({
    schema,
    values,
    onChange,
    pickImage,
    storeId,
    colors,
    defaultScheme,
    plan,
    sectionType,
}: {
    schema: readonly SettingField[]
    values: SettingValues
    /** `key` groups edits into undo steps (item lists); absent for ordinary fields. */
    onChange: (id: string, value: unknown, key?: string | null) => void
    pickImage: PickImage
    /** Needed by a `products` field, which lists the store's products. */
    storeId?: string
    /** Needed by a `scheme` field: the store's (unsaved) colour system and what "Default" means here. */
    colors?: ColorSystem
    defaultScheme?: string
    /** The store's plan: options above it are marked with the plan they need. */
    plan?: Plan
    /** The section these fields belong to: its Layout field is shown as drawings. */
    sectionType?: string
}) {
    const shown = schema.filter((f) => visible(f, values))
    if (shown.length === 0) return null
    return (
        <div className="space-y-4">
            {shown.map((f) => (
                <SettingControl key={f.id} field={f} raw={values[f.id]} values={values} onChange={(v, key) => onChange(f.id, v, key)} pickImage={pickImage} storeId={storeId} colors={colors} defaultScheme={defaultScheme} plan={plan} sectionType={sectionType} />
            ))}
        </div>
    )
}

/** A field with `showIf` shows only while that other field holds one of the listed values (its default counts). */
function visible(f: SettingField, values: SettingValues): boolean {
    if (!f.showIf) return true
    return f.showIf.in.includes(String(values[f.showIf.field] ?? ''))
}

function SettingControl({
    field: f,
    raw,
    values,
    onChange,
    pickImage,
    storeId,
    colors,
    defaultScheme,
    plan,
    sectionType,
}: {
    field: SettingField
    raw: unknown
    values: SettingValues
    onChange: (value: unknown, key?: string | null) => void
    pickImage: PickImage
    storeId?: string
    colors?: ColorSystem
    defaultScheme?: string
    plan?: Plan
    sectionType?: string
}) {
    const id = useId()
    const str = typeof raw === 'string' ? raw : raw === undefined || raw === null ? '' : String(raw)
    const fallback = 'default' in f && f.default !== undefined ? String(f.default) : ''

    switch (f.type) {
        case 'text':
            return (
                <Field label={f.label}>
                    <TextInput value={str} placeholder={f.placeholder ?? fallback} onChange={(e) => onChange(e.target.value)} />
                </Field>
            )
        case 'textarea':
            return (
                <Field label={f.label}>
                    <TextArea value={str} placeholder={f.placeholder ?? fallback} onChange={(e) => onChange(e.target.value)} />
                </Field>
            )
        case 'color':
            return (
                <Field label={f.label} htmlFor={id}>
                    <div className="flex items-center gap-2">
                        <input
                            type="color"
                            aria-label={`${f.label} colour`}
                            value={/^#[0-9a-fA-F]{6}$/.test(str) ? str : /^#[0-9a-fA-F]{6}$/.test(fallback) ? fallback : '#000000'}
                            onChange={(e) => onChange(e.target.value)}
                            className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-card p-0.5"
                        />
                        <TextInput
                            id={id}
                            className="font-mono"
                            value={str}
                            placeholder={fallback}
                            spellCheck={false}
                            invalid={str !== '' && !/^#[0-9a-fA-F]{3,8}$/.test(str)}
                            onChange={(e) => onChange(e.target.value)}
                        />
                    </div>
                </Field>
            )
        case 'font':
            return (
                <Field as="div" label={f.label} hint={str ? undefined : 'Pick a font, or search for any Google Font.'}>
                    <FontPicker label={f.label} value={str} fallback={fallback} onChange={onChange} />
                </Field>
            )
        case 'number': {
            const value = str || String(f.default ?? f.min ?? 0)
            return (
                <Field label={<span className="flex items-center justify-between"><span>{f.label}</span><span className="font-mono text-muted-foreground">{value}</span></span>}>
                    <input
                        type="range"
                        className="w-full accent-primary"
                        min={f.min ?? 0}
                        max={f.max ?? 10}
                        step={f.step ?? 1}
                        // A range's value is always a string, so nothing here can write
                        // a number into a string column (font_scale).
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                    />
                </Field>
            )
        }
        case 'select':
            // A section's Layout is chosen by picture. A stored value the options no longer list keeps the dropdown.
            if (f.id === 'layout' && sectionType && LAYOUT_SKETCHES[sectionType] && (!str || f.options.some((o) => o.value === str))) {
                return (
                    <LayoutTiles
                        label={f.label}
                        type={sectionType}
                        value={str || fallback}
                        onChange={onChange}
                        options={f.options.map((o) => ({
                            value: o.value,
                            label: o.label,
                            badge: o.plan && !planAllowsRequired(plan ?? 'free', o.plan) ? PLAN_NAMES[o.plan] : undefined,
                        }))}
                    />
                )
            }
            return (
                <Field label={f.label}>
                    <Select value={str || fallback} onChange={(e) => onChange(e.target.value)}>
                        {/* A stored value the options no longer list (an old "Pill" radius) stays selectable. */}
                        {str && !f.options.some((o) => o.value === str) && <option value={str}>{str}</option>}
                        {f.options.map((o) => (
                            <option key={o.value} value={o.value}>
                                {o.label}{o.plan && !planAllowsRequired(plan ?? 'free', o.plan) ? ` · ${PLAN_NAMES[o.plan]}` : ''}
                            </option>
                        ))}
                    </Select>
                </Field>
            )
        case 'toggle':
            return (
                <Switch
                    label={f.label}
                    checked={raw === undefined ? !!f.default : !!raw}
                    onChange={onChange}
                />
            )
        case 'image':
            return (
                <Field label={f.label} as="div">
                    <ImageField value={str} onChange={onChange} pickImage={pickImage} />
                </Field>
            )
        case 'products':
            return storeId ? (
                <Field label={f.label} as="div">
                    <ProductPicker storeId={storeId} value={raw} max={f.max} onChange={onChange} />
                </Field>
            ) : null
        case 'scheme':
            // "Default" clears the setting (undefined), so the section follows its default again.
            return colors ? (
                <SchemePicker
                    label={f.label}
                    system={colors}
                    value={raw}
                    defaultId={defaultScheme ?? colors.page}
                    onChange={(schemeId) => onChange(schemeId ?? undefined)}
                />
            ) : null
        case 'datetime':
            return (
                <Field label={f.label} hint={f.hint}>
                    <TextInput type="datetime-local" value={str} onChange={(e) => onChange(e.target.value)} />
                </Field>
            )
        case 'video':
            return <VideoField label={f.label} value={raw} onChange={onChange} storeId={storeId} canUpload={plan === 'pro'} />
        case 'items':
            return (
                <ItemsField
                    label={f.label}
                    noun={f.noun}
                    max={f.max}
                    fields={f.fields}
                    value={raw}
                    onChange={(items, key) => onChange(items, key)}
                    pickImage={pickImage}
                    storeId={storeId}
                    sectionImage={typeof values.image === 'string' ? values.image : undefined}
                />
            )
        default:
            return null
    }
}
