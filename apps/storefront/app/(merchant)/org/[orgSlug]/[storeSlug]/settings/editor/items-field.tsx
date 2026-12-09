'use client'

import { useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { Field, Select, TextArea, TextInput } from '@mcloud/ui/kit/form'
import type { ItemField, SectionItem } from '@mcloud/verticals'
import { ITEM_ICONS } from '@/lib/section-icons'
import ImageField, { type PickImage } from './image-field'
import ProductPicker from './product-picker'
import { IconAction } from './section-content'
import { applyItemOp, type ItemOp } from './item-ops'

type Item = Record<string, unknown>

/**
 * A section's own list (FAQ questions, testimonials, logos ...), edited in place. One control
 * for every list: the section's schema says which fields each item shows. `onChange` gets the
 * whole new list and an undo key: typing in one field groups into one step, add, move and
 * remove are each their own (null).
 */
export default function ItemsField({
    label, noun, max, fields, value, onChange, pickImage, storeId, sectionImage,
}: {
    label: string
    noun: string
    max: number
    fields: readonly ItemField[]
    value: unknown
    onChange: (items: Item[], key: string | null) => void
    pickImage: PickImage
    storeId?: string
    /** The section's photo, for a `point` field (where a Shop the look dot sits). */
    sectionImage?: string
}) {
    const items: Item[] = Array.isArray(value) ? value.map((v) => (v && typeof v === 'object' ? (v as Item) : {})) : []
    const [open, setOpen] = useState<number | null>(null)
    const op = (o: ItemOp) => onChange(applyItemOp(items, o, () => ({})) as Item[], null)
    const titleKey = fields.find((f) => f.kind === 'text' || f.kind === 'textarea')?.key
    const full = items.length >= max

    return (
        <Field as="div" label={label} hint={full ? `Up to ${max}.` : undefined}>
            <div className="space-y-2">
                {items.map((item, i) => {
                    const expanded = open === i
                    const raw = titleKey ? item[titleKey] : undefined
                    const title = (typeof raw === 'string' && raw.trim()) || `${capitalise(noun)} ${i + 1}`
                    return (
                        <div key={i} className="rounded-md border border-border bg-card">
                            <div className="flex items-center gap-1 pl-2 pr-1">
                                <button
                                    type="button"
                                    aria-expanded={expanded}
                                    onClick={() => setOpen(expanded ? null : i)}
                                    className="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-left text-[0.875rem] font-medium"
                                >
                                    <Icon name={expanded ? 'expand_more' : 'chevron_right'} size={16} className="text-muted-foreground" />
                                    <span className="truncate">{title}</span>
                                </button>
                                <IconAction icon="arrow_upward" label={`Move ${noun} up`} disabled={i === 0} onClick={() => { op({ op: 'move', index: i, to: i - 1 }); if (expanded) setOpen(i - 1) }} />
                                <IconAction icon="arrow_downward" label={`Move ${noun} down`} disabled={i === items.length - 1} onClick={() => { op({ op: 'move', index: i, to: i + 1 }); if (expanded) setOpen(i + 1) }} />
                                <IconAction icon="content_copy" label={`Duplicate ${noun}`} disabled={full} onClick={() => op({ op: 'duplicate', index: i })} />
                                <IconAction icon="delete" label={`Remove ${noun}`} onClick={() => { op({ op: 'delete', index: i }); setOpen(null) }} />
                            </div>
                            {expanded && (
                                <div className="space-y-4 border-t border-border p-3">
                                    {fields.map((f) => (
                                        <ItemControl
                                            key={f.key}
                                            field={f}
                                            item={item}
                                            pickImage={pickImage}
                                            storeId={storeId}
                                            sectionImage={sectionImage}
                                            onChange={(patch) => {
                                                const next = [...items]
                                                next[i] = { ...item, ...patch }
                                                onChange(next, `items:${i}:${f.key}`)
                                            }}
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                    )
                })}
                <Button className="w-full" disabled={full} onClick={() => { op({ op: 'add', index: items.length, list: '' }); setOpen(items.length) }}>
                    <Icon name="add" size={16} />
                    Add {noun}
                </Button>
            </div>
        </Field>
    )
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

function ItemControl({
    field: f, item, onChange, pickImage, storeId, sectionImage,
}: {
    field: ItemField
    item: Item
    onChange: (patch: Partial<Record<keyof SectionItem, unknown>>) => void
    pickImage: PickImage
    storeId?: string
    sectionImage?: string
}) {
    const v = item[f.key]
    switch (f.kind) {
        case 'image':
            return <Field label={f.label} as="div"><ImageField value={str(v)} onChange={(url) => onChange({ [f.key]: url })} pickImage={pickImage} /></Field>
        case 'textarea':
            return <Field label={f.label}><TextArea value={str(v)} placeholder={f.placeholder} onChange={(e) => onChange({ [f.key]: e.target.value })} /></Field>
        case 'url':
            return (
                <Field label={f.label} hint="A web link, wa.me/2547…, tel:+2547…, or a page on your store such as /store/your-shop/p/about.">
                    <TextInput value={str(v)} placeholder={f.placeholder ?? 'https://'} spellCheck={false} onChange={(e) => onChange({ [f.key]: e.target.value })} />
                </Field>
            )
        case 'icon':
            return (
                <Field label={f.label}>
                    <Select value={str(v)} onChange={(e) => onChange({ [f.key]: e.target.value })}>
                        <option value="">No icon</option>
                        {ITEM_ICONS.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                    </Select>
                </Field>
            )
        case 'stars':
            return (
                <Field label={f.label}>
                    <Select value={str(v)} onChange={(e) => onChange({ [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                        <option value="">No stars</option>
                        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'star' : 'stars'}</option>)}
                    </Select>
                </Field>
            )
        case 'product':
            return storeId ? (
                <Field label={f.label} as="div">
                    <ProductPicker storeId={storeId} value={str(v) ? [str(v)] : []} max={1} onChange={(ids) => onChange({ [f.key]: Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : '' })} />
                </Field>
            ) : null
        case 'point':
            return <PointField label={f.label} image={sectionImage} x={item.x} y={item.y} onChange={(x, y) => onChange({ x, y })} />
        default:
            return <Field label={f.label}><TextInput value={str(v)} placeholder={f.placeholder} onChange={(e) => onChange({ [f.key]: e.target.value })} /></Field>
    }
}

const pct = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : d)

/** Click on the section's photo to place this item's dot. */
function PointField({ label, image, x, y, onChange }: { label: string; image?: string; x: unknown; y: unknown; onChange: (x: number, y: number) => void }) {
    if (!image) return <p className="text-[0.8125rem] text-muted-foreground">Add the section&apos;s photo first, then click on it to place this dot.</p>
    const px = pct(x, 50)
    const py = pct(y, 50)
    return (
        <Field as="div" label={label} hint="Click on the photo where this product is.">
            <button
                type="button"
                className="relative block w-full overflow-hidden rounded-md border border-border"
                onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    onChange(Math.round(((e.clientX - r.left) / r.width) * 100), Math.round(((e.clientY - r.top) / r.height) * 100))
                }}
            >
                {/* eslint-disable-next-line @next/next/no-img-element -- merchant upload */}
                <img src={image} alt="" className="block w-full" />
                <span
                    aria-hidden
                    className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow"
                    style={{ left: `${px}%`, top: `${py}%` }}
                />
            </button>
        </Field>
    )
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
