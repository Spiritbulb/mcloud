'use client'

import '@/app/(storefront)/store/[slug]/storefront.css'
import { useEffect, useRef, useState } from 'react'
import { useCart } from '@/contexts/CartContext'
import { useRouter } from 'next/navigation'
import ClassicCheckoutPage from '@mcloud/themes/classic/CheckoutPage'
import type { MpesaConfig, GuestDetails } from '@mcloud/themes/types'
import { useStoreInfo } from '@/hooks/useStoreInfo'
import { useDeliveryZones } from '@/hooks/useDeliveryZones'
import { useDeliveryChoice } from '@/hooks/useDeliveryChoice'
import { STORE_API, webApi } from '@/lib/api-base'
import { useStoreHref } from '@/contexts/StoreContext'
import { trackCheckout, trackOrderPlaced } from '../lib/analytics'
import { submitMpesaCode, triggerDarajaStkPush, triggerPaypalOrder } from '@/lib/payment-trigger'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { ShopperSignIn } from '@/components/store/ShopperSignIn'
import { checkoutFingerprint, nextAttempt, type CheckoutAttempt } from '@/lib/checkout-attempt'

const THEME_COMPONENTS: Record<string, React.ComponentType<any>> = {
    classic: ClassicCheckoutPage,
}

export default function CheckoutPageContainer() {
    const { cartItems, loading, clearCart, storeSlug } = useCart()
    const router = useRouter()
    const { themeId, contact, currency, guestCheckout } = useStoreInfo(storeSlug)
    const href = useStoreHref()
    const { user, loading: authLoading, refresh } = useCustomerAuth()

    const [mpesaConfig, setMpesaConfig] = useState<MpesaConfig | null>(null)
    // Locations are picked on the cart; checkout shows the remembered one as a line (falls back to the list).
    const { zones: deliveryZones } = useDeliveryZones(storeSlug)
    const { zoneId: chosenZoneId } = useDeliveryChoice(storeSlug, deliveryZones)
    const [isProcessing, setIsProcessing] = useState(false)
    // The current checkout attempt's idempotency key (lib/checkout-attempt.ts). Pressing Pay again
    // for the same cart reuses it, so the route hands back the same order instead of a second one.
    const attemptRef = useRef<CheckoutAttempt | null>(null)
    const placedRef = useRef<string | null>(null)
    // Set once a paid or submitted order is on its way to the order page. Emptying the cart then
    // must not trip the empty-cart redirect below, which used to win the race and send the
    // shopper to the homepage instead of their order.
    const leavingRef = useRef(false)

    const safeCartItems = Array.isArray(cartItems) ? cartItems : []

    useEffect(() => {
        if (!loading && safeCartItems.length === 0 && !leavingRef.current) {
            router.replace(href('/'))
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, safeCartItems.length, storeSlug])

    useEffect(() => {
        if (!storeSlug) return
        fetch(`${STORE_API}/store/${storeSlug}/integrations`, {
            credentials: 'include',
        })
            .then(res => res.json())
            .then(data => {
                const m = data.mpesa
                const p = data.paypal
                setMpesaConfig({
                    type: m?.mpesa_type ?? 'till',
                    number: m?.mpesa_till ?? m?.mpesa_paybill ?? '',
                    account: m?.mpesa_account,
                    enabled: m?.enabled ?? false,
                    darajaEnabled: (m?.darajaEnabled ?? false) || !!m?.platformStk,
                    paypalEnabled: p?.enabled ?? false,
                })
            })
            .catch(err => console.error('Failed to load integrations', err))
    }, [storeSlug])

    const subtotalKES = safeCartItems.reduce((s, i) => s + i.price * i.quantity, 0)

    const createOrder = async (
        guest: GuestDetails,
        paymentMethod: 'mpesa' | 'paypal',
        deliveryZoneId: string | null,
    ): Promise<{ orderNumber: string; total: number }> => {
        if (safeCartItems.length === 0) throw new Error('Your cart is empty')

        const lines = safeCartItems.map((item) => ({
            productId: item.productId,
            variantId: item.variantId !== item.productId ? item.variantId : null,
            quantity: item.quantity,
        }))
        const contactDetails = {
            mpesaPhone: guest.mpesaPhone.trim(),
            whatsapp: guest.whatsapp.trim(),
        }
        // Sent only while nobody is signed in; the route ignores it for a signed-in shopper anyway.
        const guestEmail = user ? null : guest.email.trim().toLowerCase() || null
        const previous = attemptRef.current
        const attempt = nextAttempt(
            previous,
            checkoutFingerprint({ lines, contact: contactDetails, guestEmail, paymentMethod, deliveryZoneId }),
            () => crypto.randomUUID(),
        )
        attemptRef.current = attempt

        // The real "checkout started" moment: the shopper picked a payment method
        // and committed to it, one event per attempt — not per page view (that
        // used to fire here AND on the cart page's mount, inflating this well
        // past add_to_cart and making the funnel look inverted). A retry of the
        // same attempt is not a new one.
        if (storeSlug && attempt !== previous) trackCheckout(storeSlug)

        const post = () =>
            fetch(`/api/store/${storeSlug}/checkout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    lines,
                    contact: contactDetails,
                    ...(guestEmail ? { guestEmail } : {}),
                    paymentMethod,
                    idempotencyKey: attempt.key,
                    deliveryZoneId,
                }),
            })
        let res = await post()
        // The session token rotates when it is refreshed, so two requests refreshing at once can make
        // one of them a spurious 401. Send the same request once more (same idempotency key): it
        // carries the cookie the winner set. Only a second 401 means the shopper is signed out.
        if (res.status === 401) res = await post()
        if (res.status === 401) {
            await refresh()
            throw new Error('Sign in to place your order.')
        }
        const data = (await res.json().catch(() => ({}))) as { orderNumber?: string; total?: number; error?: string }
        if (!res.ok || !data.orderNumber) {
            // Surfaces the route's 409 ("Delivery is not available…") the same
            // way as any other checkout failure — the theme component's
            // handleCheckout catch block puts this straight into its error state.
            throw new Error(data.error ?? 'Failed to create order')
        }

        if (storeSlug && placedRef.current !== data.orderNumber) {
            placedRef.current = data.orderNumber
            trackOrderPlaced(storeSlug, safeCartItems[0]?.productId, data.orderNumber)
        }
        return { orderNumber: data.orderNumber, total: data.total ?? subtotalKES }
    }

    const handleMpesaCheckout = async (guest: GuestDetails, deliveryZoneId: string | null) => {
        setIsProcessing(true)
        try {
            const { orderNumber } = await createOrder(guest, 'mpesa', deliveryZoneId)
            await submitMpesaCode(storeSlug ?? '', orderNumber, guest.mpesaCode)
            leavingRef.current = true
            router.push(href(`/orders/${encodeURIComponent(orderNumber)}`))
            clearCart()
        } finally {
            setIsProcessing(false)
        }
    }

    const handlePaypalCheckout = async (deliveryZoneId: string | null, guestEmail: string | null) => {
        setIsProcessing(true)
        try {
            const validItems = safeCartItems
                .filter((i) => i.name?.trim() && i.price > 0 && i.quantity > 0)
                .map((i) => ({
                    name: i.name.trim().slice(0, 100),
                    sku: i.variantId?.slice(-8) || 'N/A',
                    price: Math.max(0.01, Math.round(i.price * 100) / 100),
                    quantity: Math.max(1, Math.min(999, Math.floor(i.quantity))),
                }))

            if (!validItems.length) throw new Error('No valid items in cart')

            const guest: GuestDetails = { mpesaPhone: '', mpesaCode: '', whatsapp: '', email: guestEmail ?? '' }
            const { orderNumber, total } = await createOrder(guest, 'paypal', deliveryZoneId)

            // Use the server-computed total (subtotal + delivery), not the
            // client's subtotal-only figure, so PayPal charges the right amount.
            const approvalUrl = await triggerPaypalOrder(orderNumber, validItems, total)
            window.location.href = approvalUrl
        } finally {
            setIsProcessing(false)
        }
    }

    const handleDarajaCheckout = async (phone: string, amount: number, deliveryZoneId: string | null, guestEmail: string | null) => {
        setIsProcessing(true)
        try {
            const guest: GuestDetails = { mpesaPhone: phone, mpesaCode: '', whatsapp: '', email: guestEmail ?? '' }
            const { orderNumber, total } = await createOrder(guest, 'mpesa', deliveryZoneId)
            // `total` is the server-authorized amount; prefer it over the
            // caller-supplied `amount` so the STK push always matches the order.
            return await triggerDarajaStkPush(storeSlug ?? '', orderNumber, phone, total)
        } finally {
            setIsProcessing(false)
        }
    }

    const PageComponent = THEME_COMPONENTS[themeId] ?? ClassicCheckoutPage

    return (
        <PageComponent
            storeSlug={storeSlug ?? ''}
            cartItems={safeCartItems}
            deliveryZones={deliveryZones}
            chosenZoneId={chosenZoneId}
            contact={contact}
            currency={currency}
            loading={loading}
            mpesaConfig={mpesaConfig}
            shopperEmail={user?.email ?? null}
            authLoading={authLoading}
            guestCheckout={guestCheckout}
            signInPanel={authLoading ? null : <ShopperSignIn variant="checkout" />}
            apiBaseUrl={webApi()}
            onMpesaCheckout={handleMpesaCheckout}
            onDarajaCheckout={handleDarajaCheckout}
            onPaypalCheckout={handlePaypalCheckout}
            onDarajaPaid={() => {
                leavingRef.current = true
                clearCart()
            }}
            isProcessing={isProcessing}
        />
    )
}