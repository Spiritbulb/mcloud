'use client'

import { useId, useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Select, TextInput } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { cn } from '@mcloud/ui/utils'
import {
    JOBS, MAX_SCHEMES, PALETTE_KEYS, normalizeHex, readabilityIssues, readableFix, resolveScheme,
    type ColorSystem, type Job, type JobValue, type PaletteKey,
} from '@/lib/color-logic'
import { themeDef, type StoreThemeId } from '@/lib/store-themes'
import { addScheme, deleteScheme, isGenerated, renameScheme, setJob, setPalette, setPart } from './colors-ops'
import SchemePicker, { SchemeChip, hasReadabilityIssue } from './scheme-picker'

/**
 * Theme → Colours: the palette, which scheme the page, header and footer wear, and the
 * schemes themselves. A merchant who only edits the palette never has to open a scheme:
 * the list stays collapsed, and every scheme job linked to a palette colour follows it.
 *
 * `onChange(system, key)`: edits with the same key (one picker being dragged) are one
 * undo step; a null key is always its own step.
 */

const PALETTE_LABELS: Record<PaletteKey, { name: string; hint: string }> = {
    light: { name: 'Light', hint: 'Main background' },
    soft: { name: 'Soft', hint: 'Quiet bands and panels' },
    accent: { name: 'Accent', hint: 'Highlights and badges' },
    dark: { name: 'Dark', hint: 'Buttons and the hero band' },
    ink: { name: 'Ink', hint: 'Text, or a dark background' },
}

const JOB_LABELS: Record<Job, string> = {
    background: 'Background',
    text: 'Text',
    headings: 'Headings',
    button: 'Button',
    buttonText: 'Button text',
    accent: 'Accent',
}

const ISSUE_TEXT: Record<string, string> = {
    text: 'Text is hard to read on this background',
    headings: 'Headings are hard to read on this background',
    buttonText: 'Button text is hard to read on the button',
}

type Change = (system: ColorSystem, key: string | null) => void

export default function ColorsPanel({ system, themeId, onChange }: { system: ColorSystem; themeId: StoreThemeId; onChange: Change }) {
    const [open, setOpen] = useState<string | null>(null)
    const defaults = themeDef(themeId).colorDefaults
    const full = system.schemes.length >= MAX_SCHEMES

    return (
        <section className="space-y-5">
            <div>
                <h3 className="mb-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Colours</h3>
                <p className="mb-3 text-[0.8125rem] text-muted-foreground">Your five colours. Every scheme is made from them, so changing one here changes it everywhere it is used.</p>
                <div className="space-y-2">
                    {PALETTE_KEYS.map((k) => (
                        <div key={k} className="flex items-center gap-2">
                            <ColorInput
                                label={PALETTE_LABELS[k].name}
                                value={system.palette[k]}
                                onChange={(hex) => onChange(setPalette(system, k, hex), `palette:${k}`)}
                            />
                            <div className="min-w-0">
                                <p className="text-[0.8125rem] font-medium leading-tight">{PALETTE_LABELS[k].name}</p>
                                <p className="truncate text-[0.75rem] text-muted-foreground">{PALETTE_LABELS[k].hint}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="space-y-4">
                <SchemePicker
                    label="Page"
                    system={system}
                    value={system.page}
                    onChange={(id) => id && onChange(setPart(system, 'page', id), null)}
                />
                <SchemePicker
                    label="Header"
                    system={system}
                    value={system.header}
                    defaultId={defaults.header}
                    onChange={(id) => onChange(setPart(system, 'header', id), null)}
                />
                <SchemePicker
                    label="Footer"
                    system={system}
                    value={system.footer}
                    defaultId={defaults.footer}
                    onChange={(id) => onChange(setPart(system, 'footer', id), null)}
                />
                <p className="text-[0.8125rem] text-muted-foreground">Each section picks its own scheme in its settings.</p>
            </div>

            <div>
                <h3 className="mb-1 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">Colour schemes</h3>
                <p className="mb-3 text-[0.8125rem] text-muted-foreground">Which colour does which job: background, text, buttons. Open one to change it.</p>
                <ul className="space-y-1.5">
                    {system.schemes.map((s) => (
                        <li key={s.id} className="rounded-md border border-border">
                            <button
                                type="button"
                                aria-expanded={open === s.id}
                                onClick={() => setOpen(open === s.id ? null : s.id)}
                                className="flex w-full items-center gap-2 p-1.5 text-left hover:bg-muted/40"
                            >
                                <SchemeChip system={system} id={s.id} className="w-14 shrink-0" />
                                <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium">{s.name}</span>
                                {hasReadabilityIssue(system, s.id) && (
                                    <span title="Some text is hard to read" className="flex text-amber-600">
                                        <Icon name="warning" size={16} />
                                        <span className="sr-only">Some text is hard to read</span>
                                    </span>
                                )}
                                <Icon name={open === s.id ? 'expand_less' : 'expand_more'} size={18} className="text-muted-foreground" />
                            </button>
                            {open === s.id && (
                                <SchemeEditor
                                    system={system}
                                    id={s.id}
                                    onChange={onChange}
                                    onDelete={() => { setOpen(null); onChange(deleteScheme(system, s.id), null) }}
                                />
                            )}
                        </li>
                    ))}
                </ul>
                <Button
                    size="sm"
                    className="mt-2"
                    disabled={full}
                    onClick={() => {
                        const next = addScheme(system, open ?? 'light')
                        onChange(next, null)
                        setOpen(next.schemes[next.schemes.length - 1].id)
                    }}
                >
                    <Icon name="add" size={15} />
                    Add scheme
                </Button>
                {full && <p className="mt-1.5 text-[0.75rem] text-muted-foreground">Up to {MAX_SCHEMES} schemes. Delete one to add another.</p>}
            </div>
        </section>
    )
}

function SchemeEditor({ system, id, onChange, onDelete }: { system: ColorSystem; id: string; onChange: Change; onDelete: () => void }) {
    const scheme = system.schemes.find((s) => s.id === id)!
    const { colors } = resolveScheme(system, id)
    const issues = readabilityIssues(colors)

    return (
        <div className="space-y-4 border-t border-border p-3">
            <NameInput
                value={scheme.name}
                onCommit={(name) => onChange(renameScheme(system, id, name), `name:${id}`)}
            />

            {/* Live preview: every colour is a validated hex from resolveScheme. */}
            <div className="rounded-md border border-black/10 p-4" style={{ backgroundColor: colors.background, color: colors.text }}>
                <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: colors.accent }}>New arrivals</p>
                <p className="mt-1 text-[1.125rem] font-semibold leading-tight" style={{ color: colors.headings }}>Your heading</p>
                <p className="mt-1 text-[0.8125rem]">Body text reads like this.</p>
                <div className="mt-3 flex gap-2">
                    <span className="rounded px-3 py-1.5 text-[0.75rem] font-medium" style={{ backgroundColor: colors.button, color: colors.buttonText }}>Shop now</span>
                    <span className="rounded border px-3 py-1.5 text-[0.75rem] font-medium" style={{ borderColor: colors.text, color: colors.text }}>Learn more</span>
                </div>
            </div>

            {issues.map((i) => {
                const fix = readableFix(system, id, i.job)
                return (
                    <Notice key={i.job} tone="warning" className="text-[0.8125rem]">
                        {ISSUE_TEXT[i.job]} ({i.ratio.toFixed(1)} : 1, aim for {i.target} : 1).{' '}
                        <button
                            type="button"
                            className="font-medium underline underline-offset-2"
                            onClick={() => onChange(setJob(system, id, i.job, fix), null)}
                        >
                            Use {'palette' in fix ? PALETTE_LABELS[fix.palette].name : 'a readable colour'}
                        </button>
                    </Notice>
                )
            })}

            <div className="space-y-2">
                {JOBS.map((job) => (
                    <JobRow
                        key={job}
                        job={job}
                        value={scheme.jobs[job]}
                        resolved={colors[job]}
                        onChange={(v, drag) => onChange(setJob(system, id, job, v), drag ? `job:${id}:${job}` : null)}
                    />
                ))}
            </div>

            {isGenerated(id) ? (
                <p className="text-[0.75rem] text-muted-foreground">The five built-in schemes can be changed but not deleted.</p>
            ) : (
                <Button size="sm" variant="danger" onClick={onDelete}>
                    <Icon name="delete" size={15} />
                    Delete scheme
                </Button>
            )}
        </div>
    )
}

/** One job: a palette colour, or "Custom" with its own colour. */
function JobRow({ job, value, resolved, onChange }: {
    job: Job
    value: JobValue
    resolved: string
    onChange: (v: JobValue, drag: boolean) => void
}) {
    const selectId = useId()
    const current = 'palette' in value ? value.palette : 'custom'
    return (
        <div className="flex items-center gap-2">
            <label htmlFor={selectId} className="w-24 shrink-0 text-[0.8125rem]">{JOB_LABELS[job]}</label>
            <span className="h-5 w-5 shrink-0 rounded border border-black/10" style={{ backgroundColor: resolved }} aria-hidden />
            <Select
                id={selectId}
                className="min-w-0 flex-1"
                value={current}
                onChange={(e) => {
                    const v = e.target.value
                    if (v === 'custom') onChange({ hex: resolved }, false)
                    else onChange({ palette: v as PaletteKey }, false)
                }}
            >
                {PALETTE_KEYS.map((k) => <option key={k} value={k}>{PALETTE_LABELS[k].name}</option>)}
                <option value="custom">Custom</option>
            </Select>
            {'hex' in value && (
                <ColorInput label={`${JOB_LABELS[job]} colour`} value={value.hex} onChange={(hex) => onChange({ hex }, true)} compact />
            )}
        </div>
    )
}

/**
 * A colour swatch plus its hex. The text box keeps what is being typed ("#ab") locally and
 * only reports a complete, valid colour, so half a hex never reaches the document.
 */
function ColorInput({ label, value, onChange, compact }: { label: string; value: string; onChange: (hex: string) => void; compact?: boolean }) {
    const [text, setText] = useDraft(value)
    return (
        <span className="flex shrink-0 items-center gap-1.5">
            <input
                type="color"
                aria-label={label}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="h-8 w-8 shrink-0 cursor-pointer rounded-md border border-input bg-card p-0.5"
            />
            {!compact && (
                <TextInput
                    aria-label={`${label} hex`}
                    className="w-24 font-mono"
                    value={text}
                    spellCheck={false}
                    invalid={!normalizeHex(text)}
                    onChange={(e) => {
                        setText(e.target.value)
                        const hex = normalizeHex(e.target.value)
                        if (hex) onChange(hex)
                    }}
                    onBlur={() => setText(value)}
                />
            )}
        </span>
    )
}

function NameInput({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
    const [text, setText] = useDraft(value)
    const tooLong = text.trim().length > 40
    return (
        <TextInput
            aria-label="Scheme name"
            value={text}
            maxLength={40}
            invalid={text.trim() === '' || tooLong}
            className={cn('font-medium')}
            onChange={(e) => {
                setText(e.target.value)
                if (e.target.value.trim()) onCommit(e.target.value)
            }}
            onBlur={() => setText(value)}
        />
    )
}

/** Local text for a box that edits `value`, reset whenever `value` changes from outside (undo, a preset). */
function useDraft(value: string): [string, (v: string) => void] {
    const [text, setText] = useState(value)
    const [prev, setPrev] = useState(value)
    if (prev !== value) {
        setPrev(value)
        setText(value)
    }
    return [text, setText]
}
