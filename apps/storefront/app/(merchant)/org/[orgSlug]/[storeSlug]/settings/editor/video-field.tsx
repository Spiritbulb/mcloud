'use client'

import { useRef, useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { Field } from '@mcloud/ui/kit/form'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { MAX_VIDEO_BYTES, VIDEO_TYPES } from '@mcloud/merchant/upload-key'

/**
 * The video hero's clip. Pro stores upload an mp4 or webm (up to 4 MB) through /api/upload, which
 * checks the plan again; below Pro the preview plays a sample clip and this says so.
 */
export default function VideoField({
    label, value, onChange, storeId, canUpload,
}: {
    label: string
    value: unknown
    onChange: (url: string) => void
    storeId?: string
    canUpload: boolean
}) {
    const input = useRef<HTMLInputElement>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const url = typeof value === 'string' ? value : ''

    if (!canUpload) {
        return (
            <Field as="div" label={label}>
                <p className="text-[0.8125rem] text-muted-foreground">
                    Uploading your own clip needs the Pro plan. Until then the preview plays a sample clip, and visitors see the Full-bleed photo layout.
                </p>
            </Field>
        )
    }

    async function upload(file: File) {
        setError(null)
        if (!(VIDEO_TYPES as readonly string[]).includes(file.type)) return setError('Choose an mp4 or webm video.')
        if (file.size > MAX_VIDEO_BYTES) return setError('That video is over 4 MB. Trim it or export it smaller (a few seconds at 720p is plenty).')
        if (!storeId) return setError('Could not upload right now.')
        setBusy(true)
        try {
            const name = file.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(-80) || 'hero.mp4'
            const res = await fetch(`/api/upload?key=${encodeURIComponent(`store-assets/${storeId}/hero/${name}`)}`, {
                method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
            })
            const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
            if (!res.ok || !data.url) throw new Error(data.error ?? 'Upload failed. Try again.')
            onChange(data.url)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Upload failed. Try again.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <Field as="div" label={label} hint={error ?? 'mp4 or webm, up to 4 MB. Short, silent loops work best.'}>
            <div className="space-y-2">
                {url && (
                    <video src={url} muted loop playsInline autoPlay className="aspect-video w-full rounded-md border border-border bg-muted object-cover" />
                )}
                <div className="flex gap-2">
                    <Button className="flex-1" disabled={busy} onClick={() => input.current?.click()}>
                        {busy ? <Spinner size={13} /> : <Icon name="upload" size={16} />}
                        {busy ? 'Uploading…' : url ? 'Replace clip' : 'Upload clip'}
                    </Button>
                    {url && <Button variant="ghost" disabled={busy} onClick={() => onChange('')}>Remove</Button>}
                </div>
                <input
                    ref={input}
                    type="file"
                    accept={VIDEO_TYPES.join(',')}
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }}
                />
            </div>
        </Field>
    )
}
