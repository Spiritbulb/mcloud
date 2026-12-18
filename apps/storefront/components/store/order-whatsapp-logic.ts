// The Orders screen's "WhatsApp" link: a wa.me link to the customer's number with a message
// already written, so the owner can follow up on any order in one tap. Pure.
import { whatsappDigits } from '@/lib/section-context'

export type WhatsappOrder = {
    customer_phone: string | null
    order_number: string
    status: string
    payment_status: string | null
    rejected_codes?: unknown
}

/** The code the owner rejected last, if any. */
export function lastRejectedCode(order: Pick<WhatsappOrder, 'rejected_codes'>): string | null {
    const codes = Array.isArray(order.rejected_codes) ? order.rejected_codes.filter((c): c is string => typeof c === 'string' && !!c) : []
    return codes.at(-1) ?? null
}

/** True while the owner has said the shopper's code is wrong and no new one has come in. */
export function awaitingNewCode(order: Pick<WhatsappOrder, 'status' | 'payment_status'>): boolean {
    return order.status === 'pending' && order.payment_status === 'code_rejected'
}

/** The message the link opens with. */
export function whatsappMessage(order: WhatsappOrder, store: { name: string; orderUrl: string }): string {
    const hello = `Hi, this is ${store.name} about your order ${order.order_number}.`
    if (awaitingNewCode(order)) {
        const code = lastRejectedCode(order)
        return [
            hello,
            `We couldn't find a payment for the M-Pesa code ${code ?? 'you sent'}.`,
            `Could you check it and send the right code here or on your order page? ${store.orderUrl}`,
        ].join(' ')
    }
    return hello
}

/** The wa.me link for this order, or null when the customer left no usable number. */
export function orderWhatsappLink(order: WhatsappOrder, store: { name: string; orderUrl: string }): string | null {
    const digits = whatsappDigits(order.customer_phone)
    if (!digits) return null
    return `https://wa.me/${digits}?text=${encodeURIComponent(whatsappMessage(order, store))}`
}
