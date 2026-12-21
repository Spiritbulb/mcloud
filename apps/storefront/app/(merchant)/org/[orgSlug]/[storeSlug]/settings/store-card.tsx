'use client'

// The top of Home: which store this is (logo and name, large), whether it is open, its link to copy
// and a way to visit it. Closing asks first, because visitors then see a coming soon page.

import { useState, useTransition } from 'react'
import { storefrontDisplayUrl, storefrontUrl, openExternal } from '@mcloud/merchant/storefront-url'
import { Avatar } from '@mcloud/ui/kit/avatar'
import { buttonClass } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { Switch } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { cn } from '@mcloud/ui/utils'
import { updateStoreSettings } from './actions'

export function StoreCard({ store, area, onCopied }: {
    store: { slug: string; name: string; logo_url?: string; icon_url?: string | null; active: boolean; custom_domain?: string | null }
    area?: string | null
    onCopied: () => void
}) {
    const [open, setOpen] = useState(store.active)
    const [confirmClose, setConfirmClose] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saving, start] = useTransition()
    const [copied, setCopied] = useState(false)

    const url = storefrontUrl(store.slug, store.custom_domain)

    const save = (next: boolean) => {
        setError(null)
        setOpen(next)
        start(async () => {
            const res = await updateStoreSettings(store.slug, { is_active: next }).catch(() => ({ error: 'Could not save. Try again.' }))
            if (res.error) {
                setOpen(!next)
                setError(res.error === 'Not authorized' ? 'Only owners and admins can open or close the store.' : res.error)
            }
            setConfirmClose(false)
        })
    }

    const copy = () => {
        navigator.clipboard?.writeText(url).then(() => {
            setCopied(true)
            onCopied()
            setTimeout(() => setCopied(false), 2000)
        })
    }

    return (
        <section className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-4">
                <Avatar name={store.name} src={store.icon_url || store.logo_url} className="h-14 w-14 rounded-xl text-lg sm:h-[4.5rem] sm:w-[4.5rem] sm:text-2xl" />
                <div className="min-w-0 flex-1">
                    <p className="break-words text-[1.375rem] font-extrabold sm:text-[1.5rem] leading-tight text-foreground">{store.name}</p>
                    <p className="text-[0.9375rem] text-muted-foreground sm:text-[1rem]">
                        {open ? 'Open: visitors can shop' : 'Closed: visitors see a coming soon page'}
                        {area && <> · {area}</>}
                    </p>
                </div>
                {/* Its own full-width row on a phone, so the name and status keep the space beside the logo. */}
                <div className="w-full border-t border-border pt-4 sm:w-auto sm:border-0 sm:pt-0">
                    <Switch
                        checked={open}
                        disabled={saving}
                        label={open ? 'Store open' : 'Store closed'}
                        onChange={(next) => (next ? save(true) : setConfirmClose(true))}
                    />
                </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex h-11 min-w-0 shrink-0 items-center gap-2 overflow-hidden rounded-xl border border-border bg-background pl-3 sm:flex-1">
                    <Icon name="link" size={16} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-[0.9375rem] text-foreground sm:text-[1rem]">{storefrontDisplayUrl(store.slug, store.custom_domain)}</span>
                    <button
                        type="button"
                        onClick={copy}
                        className="flex h-full shrink-0 items-center gap-1.5 border-l border-border px-4 text-[0.875rem] font-semibold text-foreground transition-colors hover:bg-muted"
                    >
                        <Icon name={copied ? 'check' : 'content_copy'} size={15} />
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    // The storefront is customer-facing: open it in the browser, not inside the app shell.
                    onClick={(e) => { e.preventDefault(); openExternal(url) }}
                    // Same height as the link box beside it.
                    className={cn(buttonClass('primary'), 'h-11 shrink-0 px-5 text-[0.9375rem]')}
                >
                    <Icon name="open_in_new" size={16} />
                    Visit storefront
                </a>
            </div>

            {error && <Notice tone="error">{error}</Notice>}

            {/* gap, not space-y: a closed dialog is display:none, so it adds no space here. */}
            <ConfirmDialog
                open={confirmClose}
                title={`Close ${store.name}?`}
                description="Visitors will see a coming soon page until you open it again. Your products, orders and settings stay as they are."
                confirmLabel="Close store"
                busy={saving}
                onConfirm={() => save(false)}
                onCancel={() => setConfirmClose(false)}
            />
        </section>
    )
}
