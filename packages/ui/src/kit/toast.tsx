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
            // Above a phone tab bar when one is on screen (AppShell sets --shell-bottom); sonner's defaults otherwise.
            offset={{ bottom: 'calc(24px + var(--shell-bottom, 0px))' }}
            mobileOffset={{ bottom: 'calc(16px + var(--shell-bottom, 0px))' }}
            style={{
                '--normal-bg': 'rgb(var(--popover))',
                '--normal-text': 'rgb(var(--popover-foreground))',
                '--normal-border': 'rgb(var(--border))',
                '--border-radius': 'var(--radius)',
                // sonner sets its own font stack on the toaster; use the app's.
                fontFamily: 'var(--font-sans, inherit)',
            } as CSSProperties}
            toastOptions={{
                style: { fontFamily: 'var(--font-sans, inherit)', fontSize: '0.9375rem' },
                classNames: { actionButton: '!rounded-full !bg-primary !px-3 !py-1.5 !text-[0.875rem] !font-semibold !text-primary-foreground' },
            }}
        />
    )
}
