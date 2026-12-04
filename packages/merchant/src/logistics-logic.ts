// The columns a merchant may set on a delivery option or zone. Rows from the logistics form are
// untrusted: anything else they carry (store_id, id, timestamps) must never reach the database.

const OPTION_COLUMNS = ['courier_name', 'is_active', 'notes', 'tracking_url_template'] as const
const ZONE_COLUMNS = ['location_name', 'rate', 'available'] as const

type Picked<K extends string> = Partial<Record<K, unknown>>

function pick<K extends string>(row: Record<string, unknown>, columns: readonly K[]): Picked<K> {
    const out: Picked<K> = {}
    for (const c of columns) if (c in row) out[c] = row[c]
    return out
}

export function deliveryOptionFields(row: Record<string, unknown>) {
    return pick(row, OPTION_COLUMNS)
}

export function deliveryZoneFields(row: Record<string, unknown>) {
    return pick(row, ZONE_COLUMNS)
}
