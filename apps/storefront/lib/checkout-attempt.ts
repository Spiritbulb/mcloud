// One idempotency key per checkout attempt (SPI-10). The checkout route returns the same order for
// the same key, so a double tap, a retry after a timed-out payment poll, or a resend after a lost
// response all land on one order. A new key is made only when what is being ordered changes: the
// lines, the contact numbers, a guest's email, the payment method or the delivery location. Pure; the checkout page
// keeps the current attempt in a ref (not in storage, so a later identical cart in a new visit gets
// a new order instead of the one already paid).

export interface CheckoutAttempt {
    fingerprint: string
    key: string
}

export interface AttemptShape {
    lines: { productId: string; variantId?: string | null; quantity: number }[]
    contact: { mpesaPhone?: string; whatsapp?: string }
    /** A guest's email; null or absent for a signed-in shopper. */
    guestEmail?: string | null
    /** Name and delivery details: they are stored on the order, so a change is a new attempt. */
    details?: { name?: string; address?: string }
    paymentMethod: 'mpesa' | 'paypal'
    deliveryZoneId: string | null
}

export function checkoutFingerprint(a: AttemptShape): string {
    const lines = a.lines
        .map((l) => `${l.productId}/${l.variantId && l.variantId !== l.productId ? l.variantId : ''}*${l.quantity}`)
        .sort()
    return JSON.stringify([
        lines,
        (a.contact.mpesaPhone ?? '').trim(),
        (a.contact.whatsapp ?? '').trim(),
        (a.guestEmail ?? '').trim().toLowerCase(),
        (a.details?.name ?? '').trim(),
        (a.details?.address ?? '').trim(),
        a.paymentMethod,
        a.deliveryZoneId ?? '',
    ])
}

/** Keep the current attempt's key while nothing changed; otherwise start a new attempt. */
export function nextAttempt(prev: CheckoutAttempt | null, fingerprint: string, newKey: () => string): CheckoutAttempt {
    if (prev && prev.fingerprint === fingerprint) return prev
    return { fingerprint, key: newKey() }
}
