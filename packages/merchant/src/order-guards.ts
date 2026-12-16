// Compare-and-set for order metadata. PostgREST cannot merge into jsonb, so every write that changes
// metadata reads it, edits it and writes it all back. Chaining these guards onto that update makes it
// land only if the payment fields are still what was read; otherwise it matches no row and the caller
// reports that the order changed. Pure, no I/O.

export type MetadataGuard = { column: string; value: string | null }

// Written by the payment callbacks and the shopper's code submission while an order stays pending.
const TEXT_FIELDS = ['payment_status', 'mpesa_transaction_code', 'mpesa_code_submissions'] as const

export function metadataGuards(meta: unknown): MetadataGuard[] {
    const m = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
    const guards: MetadataGuard[] = TEXT_FIELDS.map((k) => ({
        column: `metadata->>${k}`,
        value: m[k] == null ? null : String(m[k]),
    }))
    // An amount's JSON spelling (500 vs 500.0) may not survive a round trip, so only its absence is guarded.
    if (m.mpesa_amount_paid == null) guards.push({ column: 'metadata->>mpesa_amount_paid', value: null })
    return guards
}

type Guardable<Q> = { eq(column: string, value: string): Q; is(column: string, value: null): Q }

export function withMetadataGuards<Q extends Guardable<Q>>(query: Q, meta: unknown): Q {
    let q = query
    for (const g of metadataGuards(meta)) q = g.value === null ? q.is(g.column, null) : q.eq(g.column, g.value)
    return q
}
