// A Sentence is plain text with some phrases linked (each number links to its page). Pure.

export type SentencePart = string | { text: string; href: string }

/** The sentence as plain text. */
export function joinParts(parts: readonly SentencePart[]): string {
    return parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')
}
