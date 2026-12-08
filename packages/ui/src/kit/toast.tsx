'use client'
// Toasts for the admin apps: sonner, drawn with the app's own colour tokens. This app stores tokens as bare
// RGB triplets ("255 255 255"), so they are wrapped in rgb() here; the `.dark` tokens then apply without a
// theme prop. (The older ../sonner.tsx passes them bare, which is not a colour; it is unused.)
import type { CSSProperties } from 'react'
import { Toaster as Sonner } from 'sonner'

export { toast } from 'sonner'

export function Toaster() {
    return (
        <Sonner
            position="bottom-center"
            style={{
                '--normal-bg': 'rgb(var(--popover))',
                '--normal-text': 'rgb(var(--popover-foreground))',
                '--normal-border': 'rgb(var(--border))',
                '--border-radius': 'var(--radius)',
            } as CSSProperties}
            toastOptions={{ style: { fontFamily: 'inherit', fontSize: '0.9375rem' } }}
        />
    )
}
