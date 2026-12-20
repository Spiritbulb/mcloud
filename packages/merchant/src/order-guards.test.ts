// A write that rewrites an order's metadata must only land if the payment fields it read are
// unchanged, or a concurrent callback or code submission is silently overwritten.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { metadataGuards, withMetadataGuards } from './order-guards'

test('guards the payment fields as read, null when absent', () => {
    assert.deepEqual(metadataGuards({ payment_status: 'submitted', mpesa_transaction_code: 'QK1', mpesa_code_submissions: 2 }), [
        { column: 'metadata->>payment_status', value: 'submitted' },
        { column: 'metadata->>mpesa_transaction_code', value: 'QK1' },
        { column: 'metadata->>mpesa_code_submissions', value: '2' },
        { column: 'metadata->>mpesa_amount_paid', value: null },
    ])
})

test('an amount present is guarded only as present (its JSON spelling may differ)', () => {
    const g = metadataGuards({ mpesa_amount_paid: 500 })
    assert.equal(g.find((x) => x.column === 'metadata->>mpesa_amount_paid'), undefined)
})

test('withMetadataGuards chains eq for values and is null for absent ones', () => {
    const calls: string[] = []
    const q = {
        eq(c: string, v: string) { calls.push(`eq ${c} ${v}`); return q },
        is(c: string, v: null) { calls.push(`is ${c} ${v}`); return q },
    }
    withMetadataGuards(q, { payment_status: 'submitted' })
    assert.deepEqual(calls, [
        'eq metadata->>payment_status submitted',
        'is metadata->>mpesa_transaction_code null',
        'is metadata->>mpesa_code_submissions null',
        'is metadata->>mpesa_amount_paid null',
    ])
})
