// The logistics save takes rows straight from the request. Only the editable columns may reach the
// database: a client-sent store_id (or any other column) once let one store overwrite another
// store's delivery zones (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { deliveryOptionFields, deliveryZoneFields } from './logistics-logic'

test('zone fields keep only location_name, rate and available', () => {
    const fields = deliveryZoneFields({
        id: 'z1',
        store_id: 'victim-store',
        location_name: 'Nairobi CBD',
        rate: 200,
        available: true,
        created_at: '2020-01-01',
    })
    assert.deepEqual(fields, { location_name: 'Nairobi CBD', rate: 200, available: true })
})

test('zone fields omit columns the client did not send', () => {
    assert.deepEqual(deliveryZoneFields({ location_name: 'Westlands' }), { location_name: 'Westlands' })
})

test('option fields keep only the editable columns', () => {
    const fields = deliveryOptionFields({
        id: 'o1',
        store_id: 'victim-store',
        courier_name: 'G4S',
        is_active: true,
        notes: null,
        tracking_url_template: 'https://track/{n}',
        org_id: 'x',
    })
    assert.deepEqual(fields, {
        courier_name: 'G4S',
        is_active: true,
        notes: null,
        tracking_url_template: 'https://track/{n}',
    })
})

const dataSrc = readFileSync(path.join(import.meta.dirname, 'logistics-data.ts'), 'utf8')

function body(fn: string): string {
    const start = dataSrc.indexOf(`export async function ${fn}(`)
    assert.ok(start !== -1, `${fn} not found`)
    const next = dataSrc.indexOf('\nexport ', start + 1)
    return dataSrc.slice(start, next === -1 ? undefined : next)
}

for (const fn of ['saveDeliveryOption', 'saveDeliveryZone']) {
    test(`${fn} never upserts and scopes its update to the store`, () => {
        const b = body(fn)
        assert.doesNotMatch(b, /\.upsert\(/, 'an upsert on a foreign id rewrites that row')
        assert.match(b, /\.update\([\s\S]*?\.eq\('id', id\)\s*\.eq\('store_id', storeId\)/)
        assert.match(b, /Fields\(/, 'writes must go through the field whitelist')
    })
}
