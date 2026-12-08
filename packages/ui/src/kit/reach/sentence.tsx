import Link from 'next/link'
import { cn } from '../../utils'
import type { SentencePart } from './sentence-logic'

/** A paragraph that talks like a person, with its numbers linking to their pages. */
export function Sentence({ parts, className }: { parts: readonly SentencePart[]; className?: string }) {
    return (
        <p className={cn('max-w-3xl text-[1.25rem] leading-relaxed text-foreground', className)}>
            {parts.map((p, i) => typeof p === 'string'
                ? <span key={i}>{p}</span>
                : (
                    <Link key={i} href={p.href} className="font-bold text-primary underline decoration-[rgb(var(--highlight))] decoration-2 underline-offset-4 hover:decoration-primary">
                        {p.text}
                    </Link>
                ))}
        </p>
    )
}
