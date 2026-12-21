import { cn } from '../utils'
import { Spinner } from './skeleton'

// The one loading state for data a screen fetches: a spinner in the theme's primary colour (Reach green on the
// store dashboard, via reach-theme.css), centred where the content will appear. It fades in after a short delay,
// so a fast load never flashes it. Skeletons only help when they copy the real layout exactly and keep copying
// it as that layout changes; this needs no upkeep and never shows a shape the page does not end up with.
//
// `page`: fills the content area of a shell already on screen (route loading.tsx, a whole screen's first load).
// Otherwise it fills a panel or table body, with a fixed minimum height so the panel does not collapse.
// Before any shell is on screen, use BrandLoader / ReachLoader instead.

const css = `
@keyframes mc-loading-in { from { opacity: 0 } to { opacity: 1 } }
.mc-loading { opacity: 0; animation: mc-loading-in .2s ease-out .15s forwards }
@media (prefers-reduced-motion: reduce) { .mc-loading { animation-duration: 0s } }
`

export function Loading({ label = 'Loading…', page = false, className }: { label?: string; page?: boolean; className?: string }) {
    return (
        <div
            role="status"
            aria-busy
            className={cn(
                'mc-loading flex items-center justify-center text-primary',
                page ? 'min-h-[calc(100dvh-6rem)] w-full md:min-h-[calc(100dvh-7rem)]' : 'min-h-40 px-6 py-10',
                className,
            )}
        >
            <style>{css}</style>
            <Spinner size={page ? 26 : 22} />
            <span className="sr-only">{label}</span>
        </div>
    )
}
