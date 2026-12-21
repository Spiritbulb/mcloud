// Order numbers: ORD-<ms>-<13 base36 chars>. The number is a capability (lib/order-view.ts), so its
// random part comes from the CSPRNG: 64 bits, padded so every number has the same length.
import { randomBytes } from 'node:crypto'

export function newOrderNumber(now: number = Date.now(), bytes: Buffer = randomBytes(8)): string {
    const random = bytes.readBigUInt64BE().toString(36).toUpperCase().padStart(13, '0')
    return `ORD-${now}-${random}`
}
