// What checkout does with the contact numbers a signed-in shopper types. Pure; orders.ts applies it.

export type CheckoutContact = { mpesaPhone: string | null; whatsapp: string | null }

function clean(v: unknown): string | null {
    if (typeof v !== 'string') return null
    return v.trim() || null
}

/** Trim, turn '' into null, and let WhatsApp fall back to the M-PESA number. */
export function normalizeContact(raw: { mpesaPhone?: unknown; whatsapp?: unknown } | undefined): CheckoutContact {
    const mpesaPhone = clean(raw?.mpesaPhone)
    return { mpesaPhone, whatsapp: clean(raw?.whatsapp) ?? mpesaPhone }
}

/** The numbers to copy onto the shopper's customer row: only the ones the row does not have yet. */
export function contactBackfill(
    row: { mpesa_phone: string | null; whatsapp_number: string | null },
    c: CheckoutContact,
): { mpesa_phone?: string; whatsapp_number?: string } {
    const out: { mpesa_phone?: string; whatsapp_number?: string } = {}
    if (!row.mpesa_phone?.trim() && c.mpesaPhone) out.mpesa_phone = c.mpesaPhone
    if (!row.whatsapp_number?.trim() && c.whatsapp) out.whatsapp_number = c.whatsapp
    return out
}
