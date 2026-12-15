'use client'

import { useState } from 'react'
import { cn } from '../utils'
import { initials } from './ui-logic'

/**
 * Logo or initials in a small tile. `shape="circle"` for people, "square" for stores.
 * The image is fitted, not cropped: most store and org logos are wide wordmarks, and cropping one
 * to a square leaves its middle letters. The tile's grey shows around a non-square logo.
 * An image that fails to load (a deleted upload, a dead URL) falls back to initials, like no image.
 */
export function Avatar({ name, src, shape = 'square', className }: {
    name: string | null
    src?: string | null
    shape?: 'circle' | 'square'
    /** Size overrides, e.g. 'h-16 w-16 rounded-xl text-xl' for a large store tile. */
    className?: string
}) {
    // Remember which src failed, so a new src gets a fresh try.
    const [failedSrc, setFailedSrc] = useState<string | null>(null)
    const showImage = !!src && src !== failedSrc

    return (
        <span
            className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden text-[0.6875rem] font-bold',
                showImage ? 'bg-muted' : 'store-avatar-fallback',
                shape === 'circle' ? 'rounded-full' : 'rounded-md',
                className,
            )}
        >
            {showImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={src}
                    alt=""
                    className="h-full w-full object-contain"
                    onError={() => setFailedSrc(src)}
                    // A server-rendered image can fail before hydration attaches onError; catch that here.
                    // decode() rejects only for an image that cannot load (naturalWidth is 0 for some valid SVGs).
                    ref={(img) => {
                        if (img?.complete) img.decode().catch(() => setFailedSrc(src))
                    }}
                />
            ) : (
                initials(name)
            )}
        </span>
    )
}
