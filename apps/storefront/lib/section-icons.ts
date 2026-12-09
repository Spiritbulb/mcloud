// The icons a Columns item (and other lists) can show. Fixed: merchants pick one, never upload.
// packages/liquid/themes/classic/snippets/icon.liquid draws each; section-icons.test.ts checks
// that every id here has a drawing there. Client-safe.

export const ITEM_ICONS = [
    { id: 'delivery', label: 'Delivery' },
    { id: 'payment', label: 'Payment' },
    { id: 'quality', label: 'Quality' },
    { id: 'support', label: 'Support' },
    { id: 'location', label: 'Location' },
    { id: 'time', label: 'Time' },
    { id: 'star', label: 'Star' },
    { id: 'heart', label: 'Heart' },
] as const

export type ItemIconId = (typeof ITEM_ICONS)[number]['id']
