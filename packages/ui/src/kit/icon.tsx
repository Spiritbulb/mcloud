import { cn } from '../utils'

/**
 * Material Symbols glyph. The size is set inline on purpose: Google's icon stylesheet is unlayered
 * (`font-size: 24px`), so it beats Tailwind's `text-[1rem]` utilities, and every icon would render
 * at 24px whatever class it was given.
 */
export function Icon({ name, size = 18, className, filled }: {
    name: string
    size?: number
    className?: string
    /** The solid glyph (the font's FILL axis), e.g. for the active tab. */
    filled?: boolean
}) {
    return (
        <span
            aria-hidden
            className={cn('material-symbols-outlined shrink-0 select-none leading-none', className)}
            // rem, not px, so a page that sets a larger root size (the store dashboard) scales icons with its text.
            style={{ fontSize: `${size / 16}rem`, width: `${size / 16}rem`, height: `${size / 16}rem`, lineHeight: 1, ...(filled ? { fontVariationSettings: "'FILL' 1" } : {}) }}
        >
            {name}
        </span>
    )
}
