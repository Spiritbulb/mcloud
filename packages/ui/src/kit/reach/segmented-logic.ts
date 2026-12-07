// Keyboard movement for SegmentedControl (a radio group). Pure.

/** The index a key moves to among `count` options from `index`, or null if the key does nothing. */
export function nextSegment(count: number, index: number, key: string): number | null {
    if (count <= 0) return null
    const from = index < 0 ? -1 : index
    switch (key) {
        case 'ArrowRight':
        case 'ArrowDown':
            return (from + 1) % count
        case 'ArrowLeft':
        case 'ArrowUp':
            return from <= 0 ? count - 1 : from - 1
        case 'Home':
            return 0
        case 'End':
            return count - 1
        default:
            return null
    }
}
