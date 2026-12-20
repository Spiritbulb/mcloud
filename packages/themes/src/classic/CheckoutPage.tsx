'use client'

import { useState, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
    Loader2, Info, AlertCircle, Phone, Mail, MessageCircle, MapPin, User,
    CheckCircle2, XCircle, ChevronLeft, ChevronDown, ShoppingBag,
} from 'lucide-react'
import { formatKES, formatMoney, formatUSD, inKes, inUsd } from '../../../../apps/storefront/lib/currency'
import { initialZoneId } from '../../../../apps/storefront/lib/delivery-zones-logic'
import { parseGuestEmail } from '../../../../apps/storefront/lib/guest-checkout-logic'
import { cartLineName, checkoutDetailsError } from '../../../../apps/storefront/lib/checkout-details-logic'
import { useStoreHref } from '../../../../apps/storefront/contexts/StoreContext'
import { Button } from '@mcloud/ui/button'
import { Input } from '@mcloud/ui/input'
import { Label } from '@mcloud/ui/label'
import { CopyButton } from '../../../../apps/storefront/components/animate-ui/components/buttons/copy'
import { imageOrNull } from '../image-logic'
import type { CartItem, CheckoutPageProps, DeliveryZone, GuestDetails } from '../types'

const EMPTY_GUEST: GuestDetails = { mpesaPhone: '', mpesaCode: '', whatsapp: '', email: '', name: '', address: '' }

type DarajaState =
    | { phase: 'idle' }
    | { phase: 'waiting'; orderId: string; checkoutRequestId: string }
    | { phase: 'success'; mpesaCode: string }
    | { phase: 'failed'; reason: string; orderId: string; timedOut: boolean }

const SUBTLE = { color: 'var(--sf-foreground-subtle)' }
const STRONG = { color: 'var(--sf-foreground)' }

function SectionTitle({ n, children }: { n: number; children: React.ReactNode }) {
    return (
        <h2 className="flex items-center gap-2 text-xs uppercase tracking-wider" style={SUBTLE}>
            <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-medium"
                style={{ backgroundColor: 'var(--sf-foreground)', color: 'var(--sf-background)' }}
            >
                {n}
            </span>
            {children}
        </h2>
    )
}

/** The items, delivery and total: beside the form on desktop, folded under a bar on phones. */
function OrderSummary({ cartItems, currency, subtotal, zone, zonesExist, total }: {
    cartItems: CartItem[]
    currency: string
    subtotal: number
    zone: DeliveryZone | null
    zonesExist: boolean
    total: number
}) {
    return (
        <div className="space-y-4">
            <ul className="space-y-3">
                {cartItems.map((item) => {
                    const src = imageOrNull(item.image)
                    return (
                        <li key={item.variantId} className="flex items-center gap-3">
                            <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden" style={{ backgroundColor: 'var(--sf-muted)' }}>
                                {src ? (
                                    <img src={src} alt="" className="h-full w-full object-cover" />
                                ) : (
                                    <div className="flex h-full w-full items-center justify-center">
                                        <ShoppingBag className="h-5 w-5" style={{ ...STRONG, opacity: 0.3 }} aria-hidden />
                                    </div>
                                )}
                                <span
                                    className="absolute -right-0 -top-0 min-w-5 px-1 text-center text-[10px] leading-5"
                                    style={{ backgroundColor: 'var(--sf-foreground)', color: 'var(--sf-background)' }}
                                    aria-label={`Quantity ${item.quantity}`}
                                >
                                    {item.quantity}
                                </span>
                            </div>
                            <span className="min-w-0 flex-1 text-sm leading-snug line-clamp-2" style={STRONG}>{cartLineName(item.name)}</span>
                            <span className="text-sm tabular-nums" style={STRONG}>{formatMoney(item.price * item.quantity, currency)}</span>
                        </li>
                    )
                })}
            </ul>
            <div style={{ height: '1px', backgroundColor: 'var(--sf-border)' }} />
            <div className="space-y-2 text-sm" style={SUBTLE}>
                <div className="flex justify-between"><span>Subtotal</span><span style={STRONG}>{formatMoney(subtotal, currency)}</span></div>
                <div className="flex justify-between gap-3">
                    <span>Delivery{zone ? ` · ${zone.location_name}` : ''}</span>
                    <span style={STRONG}>{zone ? formatMoney(zone.rate, currency) : zonesExist ? 'Choose a location' : 'Free'}</span>
                </div>
            </div>
            <div style={{ height: '1px', backgroundColor: 'var(--sf-border)' }} />
            <div className="flex items-baseline justify-between">
                <span className="text-sm" style={STRONG}>Total</span>
                <span className="sf-heading text-2xl font-light" style={STRONG}>{formatMoney(total, currency)}</span>
            </div>
        </div>
    )
}

export default function ClassicCheckoutPage({
    deliveryZones = [],
    chosenZoneId = null,
    contact,
    cartItems,
    loading,
    mpesaConfig,
    onMpesaCheckout,
    onDarajaCheckout,
    onPaypalCheckout,
    onDarajaPaid,
    apiBaseUrl,
    isProcessing,
    currency = 'KES',
    shopperEmail,
    signInPanel,
    authLoading = false,
    guestCheckout = true,
}: CheckoutPageProps) {
    const router = useRouter()
    const [paymentMethod, setPaymentMethod] = useState<'paypal' | 'mpesa'>('mpesa')
    const [guest, setGuest] = useState<GuestDetails>(EMPTY_GUEST)
    const [error, setError] = useState('')
    const [darajaState, setDarajaState] = useState<DarajaState>({ phase: 'idle' })
    const [summaryOpen, setSummaryOpen] = useState(false)
    // A shopper who is not signed in checks out as a guest where the store allows it, unless they
    // chose to sign in instead. A guest gives an email for the receipt and order updates.
    const [wantsSignIn, setWantsSignIn] = useState(false)
    const asGuest = !shopperEmail && guestCheckout && !wantsSignIn
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const href = useStoreHref()
    // The location comes from the cart (chosenZoneId, still valid). Without one, the list below is the
    // fallback. Nothing is preselected when there is a choice: defaulting to the first zone quietly
    // charged shoppers for an area they never picked. Derived, not stored once, because the zones load
    // after the first render.
    const [pickedZoneId, setDeliveryZoneId] = useState<string | null>(null)
    const deliveryZoneId = pickedZoneId ?? chosenZoneId ?? initialZoneId(deliveryZones)
    const fromCart = !pickedZoneId && !!chosenZoneId

    const selectedZone = deliveryZones.find((z) => z.id === deliveryZoneId) ?? null
    const shipping = selectedZone?.rate ?? 0

    const stopPolling = useCallback(() => {
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
    }, [])

    const startPolling = useCallback((orderId: string) => {
        let attempts = 0
        const MAX = 40
        pollRef.current = setInterval(async () => {
            attempts++
            try {
                // apiBaseUrl is the web app's API: cross-origin, so no credentials.
                const res = await fetch(`${apiBaseUrl}/payments/mpesa/status?orderId=${orderId}`)
                const data = await res.json()
                if (data.paymentStatus === 'completed') {
                    stopPolling()
                    setDarajaState({ phase: 'success', mpesaCode: data.mpesaCode ?? '' })
                    // Empty the cart as the order page opens, not before: the summary stays on screen meanwhile.
                    setTimeout(() => {
                        router.push(href(`/orders/${encodeURIComponent(orderId)}`))
                        onDarajaPaid?.()
                    }, 1800)
                } else if (data.paymentStatus === 'failed') {
                    stopPolling()
                    setDarajaState({ phase: 'failed', orderId, timedOut: false, reason: 'The payment was cancelled or did not go through. You have not been charged.' })
                } else if (attempts >= MAX) {
                    stopPolling()
                    setDarajaState({ phase: 'failed', orderId, timedOut: true, reason: "We haven't heard back from M-PESA yet. If you entered your PIN, check your order before paying again." })
                }
            } catch {
                // network blip — keep polling
            }
        }, 3000)
    }, [stopPolling, router, apiBaseUrl, onDarajaPaid, href])

    const setField = (field: keyof GuestDetails) =>
        (e: React.ChangeEvent<HTMLInputElement>) =>
            setGuest((prev) => ({ ...prev, [field]: e.target.value }))

    // In the store's currency. M-Pesa is charged in shillings and PayPal in dollars, converted the
    // way the servers convert (lib/currency.ts).
    const subtotal = cartItems.reduce((s, i) => s + i.price * i.quantity, 0)
    const total = subtotal + shipping
    const totalKES = inKes(total, currency)
    const totalUSD = inUsd(total, currency)

    const isDaraja = paymentMethod === 'mpesa' && mpesaConfig?.darajaEnabled
    const showMethodChoice = !!mpesaConfig?.paypalEnabled

    const validate = (): string | null => {
        if (asGuest && !parseGuestEmail(guest.email)) {
            return guest.email.trim() ? 'Enter a valid email address' : 'Email is required for your receipt'
        }
        const detailsError = checkoutDetailsError(guest)
        if (detailsError) return detailsError
        if (deliveryZones.length > 0 && !deliveryZoneId) {
            return 'Select a delivery location'
        }
        if (paymentMethod === 'mpesa') {
            if (!guest.mpesaPhone.trim()) return 'M-PESA phone number is required'
            if (!/^(?:\+?254|0)[17]\d{8}$/.test(guest.mpesaPhone.replace(/\s/g, '')))
                return 'Enter a valid Kenyan phone number (e.g. 0712345678)'
            if (!isDaraja) {
                if (!guest.mpesaCode.trim()) return 'M-PESA transaction code is required'
                // M-PESA confirmation codes are ten letters and digits, e.g. QW12ABCDEF.
                if (!/^[A-Z0-9]{10}$/.test(guest.mpesaCode.trim().toUpperCase()))
                    return 'The M-PESA code is 10 letters and numbers, like QW12ABCDEF'
            }
        }
        return null
    }

    const handleCheckout = async () => {
        if (isDaraja && darajaState.phase === 'waiting') return
        const err = validate()
        if (err) { setError(err); return }
        setError('')
        const form: GuestDetails = {
            ...guest,
            email: asGuest ? parseGuestEmail(guest.email) ?? '' : '',
            mpesaPhone: guest.mpesaPhone.replace(/\s/g, ''),
            mpesaCode: guest.mpesaCode.trim().toUpperCase(),
        }
        try {
            if (paymentMethod === 'mpesa' && isDaraja) {
                const result = await onDarajaCheckout(form, totalKES, deliveryZoneId)
                setDarajaState({ phase: 'waiting', orderId: result.orderId, checkoutRequestId: result.checkoutRequestId })
                startPolling(result.orderId)
            } else if (paymentMethod === 'mpesa') {
                await onMpesaCheckout(form, deliveryZoneId)
            } else if (paymentMethod === 'paypal') {
                await onPaypalCheckout(form, deliveryZoneId)
            }
        } catch (e: any) {
            setError(e.message || 'Checkout failed')
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-10 h-10 animate-spin" style={{ ...STRONG, opacity: 0.4 }} />
            </div>
        )
    }

    const summary = (
        <OrderSummary
            cartItems={cartItems}
            currency={currency}
            subtotal={subtotal}
            zone={selectedZone}
            zonesExist={deliveryZones.length > 0}
            total={total}
        />
    )

    const payLabel = isDaraja
        ? <><Phone className="mr-2 h-4 w-4" />Pay {formatKES(totalKES)} with M-PESA</>
        : paymentMethod === 'mpesa'
            ? <>Confirm payment · {formatKES(totalKES)}</>
            : <>Continue to PayPal · {formatUSD(totalUSD)}</>

    return (
        <div className="min-h-screen">
            {/* Phones: the order folded into one bar under the header, total always visible. */}
            <div className="lg:hidden border-b" style={{ borderColor: 'var(--sf-border)', backgroundColor: 'color-mix(in srgb, var(--sf-muted) 50%, var(--sf-background))' }}>
                <button
                    type="button"
                    className="sf-plain flex w-full items-center justify-between gap-3 px-4 py-3.5 text-sm"
                    aria-expanded={summaryOpen}
                    aria-controls="checkout-summary"
                    onClick={() => setSummaryOpen((o) => !o)}
                >
                    <span className="inline-flex items-center gap-1.5" style={STRONG}>
                        <ShoppingBag className="h-4 w-4" />
                        {summaryOpen ? 'Hide' : 'Show'} order summary
                        <ChevronDown className={`h-4 w-4 transition-transform ${summaryOpen ? 'rotate-180' : ''}`} />
                    </span>
                    <span className="sf-heading text-lg font-light" style={STRONG}>{formatMoney(total, currency)}</span>
                </button>
                {summaryOpen && <div id="checkout-summary" className="px-4 pb-5">{summary}</div>}
            </div>

            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-10">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
                    {/* ── The form ── */}
                    <div className="lg:col-span-7 min-w-0">
                        <Link href={href('/cart')} className="inline-flex items-center gap-1 text-sm mb-4" style={SUBTLE}>
                            <ChevronLeft className="w-4 h-4" />
                            Back to cart
                        </Link>
                        <h1 className="sf-heading text-2xl font-light mb-6">Checkout</h1>

                        {authLoading ? (
                            <div className="flex justify-center py-8" role="status" aria-label="Loading">
                                <div className="h-7 w-7 rounded-full border-2 border-(--sf-foreground) border-t-transparent animate-spin" />
                            </div>
                        ) : !shopperEmail && !asGuest ? (
                            <div className="space-y-3">
                                {signInPanel}
                                {guestCheckout && (
                                    <p className="text-center text-xs" style={SUBTLE}>
                                        <button type="button" className="sf-plain underline underline-offset-4" onClick={() => setWantsSignIn(false)}>
                                            Check out as a guest instead
                                        </button>
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-8">
                                {/* 1 ── Contact */}
                                <section className="space-y-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <SectionTitle n={1}>Contact</SectionTitle>
                                        {asGuest && (
                                            <button
                                                type="button"
                                                className="sf-plain text-xs underline underline-offset-4"
                                                style={SUBTLE}
                                                onClick={() => setWantsSignIn(true)}
                                                disabled={isProcessing}
                                            >
                                                Have an account? Sign in
                                            </button>
                                        )}
                                    </div>
                                    {shopperEmail ? (
                                        <p className="text-sm" style={SUBTLE}>
                                            Signed in as <span className="font-medium" style={STRONG}>{shopperEmail}</span>
                                        </p>
                                    ) : (
                                        <div className="space-y-1.5">
                                            <Label htmlFor="guest-email" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                                <Mail className="w-3 h-3" />
                                                Email <span className="sf-required">*</span>
                                            </Label>
                                            <Input
                                                id="guest-email"
                                                type="email"
                                                value={guest.email}
                                                onChange={setField('email')}
                                                placeholder="you@example.com"
                                                autoComplete="email"
                                                autoCapitalize="none"
                                                spellCheck={false}
                                                disabled={isProcessing}
                                            />
                                            <p className="text-xs" style={SUBTLE}>We&apos;ll send your receipt and order updates here.</p>
                                        </div>
                                    )}
                                </section>

                                {/* 2 ── Delivery */}
                                <section className="space-y-3">
                                    <SectionTitle n={2}>Delivery</SectionTitle>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="full-name" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                            <User className="w-3 h-3" />
                                            Full name <span className="sf-required">*</span>
                                        </Label>
                                        <Input id="full-name" value={guest.name} onChange={setField('name')} autoComplete="name" disabled={isProcessing} />
                                    </div>

                                    {/* The location picked on the cart, as one line; Change goes back there. */}
                                    {fromCart && selectedZone && (
                                        <div className="flex items-center justify-between gap-3 border px-3 py-2.5 text-sm" style={{ borderColor: 'var(--sf-border)' }}>
                                            <span className="inline-flex items-center gap-1.5">
                                                <MapPin className="h-3.5 w-3.5" style={SUBTLE} />
                                                <span className="font-medium">{selectedZone.location_name}</span>
                                                <span style={SUBTLE}> · {formatMoney(selectedZone.rate, currency)}</span>
                                            </span>
                                            <Link href={href('/cart')} className="underline underline-offset-4 shrink-0" style={SUBTLE}>Change</Link>
                                        </div>
                                    )}
                                    {/* Fallback list, when nothing valid was picked on the cart (an old tab, a direct link). */}
                                    {deliveryZones.length > 0 && !(fromCart && selectedZone) && (
                                        <div className="space-y-1.5">
                                            <p className="text-xs" style={SUBTLE}>Delivery location <span className="sf-required">*</span></p>
                                            {deliveryZones.map((zone) => (
                                                <button
                                                    key={zone.id}
                                                    type="button"
                                                    disabled={!zone.available || isProcessing}
                                                    onClick={() => setDeliveryZoneId(zone.id)}
                                                    aria-pressed={deliveryZoneId === zone.id}
                                                    className={`w-full flex items-center justify-between px-3 py-2.5 text-sm border transition-colors sf-pill ${deliveryZoneId === zone.id ? 'sf-pill-active' : 'sf-pill-inactive'}`}
                                                    style={{ opacity: zone.available ? 1 : 0.45, cursor: zone.available ? 'pointer' : 'not-allowed' }}
                                                >
                                                    <span>{zone.location_name}</span>
                                                    <span>{zone.available ? formatMoney(zone.rate, currency) : 'Unavailable'}</span>
                                                </button>
                                            ))}
                                            {!selectedZone && (
                                                <p className="text-xs" style={SUBTLE}>
                                                    Don&apos;t see your area?{' '}
                                                    {contact?.email || contact?.whatsapp ? (
                                                        <>
                                                            <Link
                                                                href={contact.email ? `mailto:${contact.email}` : `https://wa.me/${(contact.whatsapp ?? '').replace(/\D/g, '')}`}
                                                                className="underline underline-offset-2"
                                                            >
                                                                Contact us
                                                            </Link>{' '}
                                                            to arrange delivery.
                                                        </>
                                                    ) : (
                                                        <>Contact the seller to arrange delivery.</>
                                                    )}
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <div className="space-y-1.5">
                                        <Label htmlFor="delivery-details" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                            <MapPin className="w-3 h-3" />
                                            Delivery details <span style={{ opacity: 0.6 }}>(optional)</span>
                                        </Label>
                                        <Input
                                            id="delivery-details"
                                            value={guest.address}
                                            onChange={setField('address')}
                                            placeholder="Building, floor, landmark"
                                            autoComplete="street-address"
                                            disabled={isProcessing}
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="whatsapp" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                            <MessageCircle className="w-3 h-3" />
                                            WhatsApp <span style={{ opacity: 0.6 }}>(optional, if not your M-PESA number)</span>
                                        </Label>
                                        <Input id="whatsapp" value={guest.whatsapp} onChange={setField('whatsapp')} inputMode="tel" autoComplete="tel" disabled={isProcessing} />
                                    </div>
                                </section>

                                {/* 3 ── Payment */}
                                <section className="space-y-3">
                                    <SectionTitle n={3}>Payment</SectionTitle>
                                    {showMethodChoice && (
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setPaymentMethod('mpesa')}
                                                disabled={isProcessing || !mpesaConfig?.enabled}
                                                className={`flex-1 py-2.5 text-sm border transition-colors sf-pill ${paymentMethod === 'mpesa' ? 'sf-pill-active' : 'sf-pill-inactive'}`}
                                            >
                                                M-PESA
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setPaymentMethod('paypal')}
                                                disabled={isProcessing}
                                                className={`flex-1 py-2.5 text-sm border transition-colors sf-pill ${paymentMethod === 'paypal' ? 'sf-pill-active' : 'sf-pill-inactive'}`}
                                            >
                                                PayPal
                                            </button>
                                        </div>
                                    )}
                                    {!mpesaConfig?.enabled && !mpesaConfig?.paypalEnabled && (
                                        <p className="text-xs" style={SUBTLE}>Payments are not yet configured for this store.</p>
                                    )}

                                    {paymentMethod === 'mpesa' && (
                                        <div className="space-y-4">
                                            {darajaState.phase === 'waiting' && (
                                                <div className="flex flex-col items-center gap-4 py-6 text-center" role="status">
                                                    <div className="relative">
                                                        <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--sf-success) 12%, var(--sf-background))' }}>
                                                            <Phone className="w-7 h-7" style={{ color: 'var(--sf-success)' }} />
                                                        </div>
                                                        <Loader2 className="w-5 h-5 animate-spin absolute -bottom-1 -right-1" style={{ color: 'var(--sf-success)' }} />
                                                    </div>
                                                    <div>
                                                        <p className="text-sm font-medium" style={STRONG}>Check your phone</p>
                                                        <p className="text-xs mt-1 leading-relaxed" style={SUBTLE}>
                                                            Enter your M-PESA PIN on {guest.mpesaPhone} to pay{' '}
                                                            <span className="font-medium" style={STRONG}>{formatKES(totalKES)}</span>.
                                                            <br />Keep this page open. A new prompt can&apos;t arrive while this one is open.
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="sf-plain text-xs underline underline-offset-2"
                                                        style={SUBTLE}
                                                        onClick={() => { stopPolling(); setDarajaState({ phase: 'idle' }) }}
                                                    >
                                                        Change number
                                                    </button>
                                                </div>
                                            )}

                                            {darajaState.phase === 'success' && (
                                                <div className="flex flex-col items-center gap-3 py-6 text-center" role="status">
                                                    <CheckCircle2 className="w-12 h-12" style={{ color: 'var(--sf-success)' }} />
                                                    <div>
                                                        <p className="text-sm font-medium" style={STRONG}>Payment confirmed!</p>
                                                        <p className="text-xs mt-1" style={SUBTLE}>Taking you to your order…</p>
                                                    </div>
                                                </div>
                                            )}

                                            {darajaState.phase === 'failed' && (
                                                <div className="flex flex-col items-center gap-3 py-4 text-center" role="alert">
                                                    <XCircle className="w-10 h-10" style={{ color: 'var(--sf-accent)' }} />
                                                    <p className="text-xs leading-relaxed" style={SUBTLE}>{darajaState.reason}</p>
                                                    <div className="flex flex-wrap items-center justify-center gap-4">
                                                        <Button size="sm" className="sf-btn-primary" disabled={isProcessing} onClick={() => { setDarajaState({ phase: 'idle' }); void handleCheckout() }}>
                                                            Resend prompt
                                                        </Button>
                                                        {darajaState.timedOut && (
                                                            <Link href={href(`/orders/${encodeURIComponent(darajaState.orderId)}`)} className="text-xs underline underline-offset-2" style={STRONG}>
                                                                Check my order
                                                            </Link>
                                                        )}
                                                    </div>
                                                </div>
                                            )}

                                            {darajaState.phase === 'idle' && !isDaraja && (
                                                <div className="sf-mpesa-instructions p-4 text-xs leading-relaxed">
                                                    <p className="text-xs uppercase tracking-wider font-medium mb-3" style={SUBTLE}>How to pay</p>
                                                    <ol className="space-y-2">
                                                        {[
                                                            <>M-PESA → Lipa na M-PESA → {mpesaConfig?.type === 'paybill' ? 'Pay Bill' : 'Buy Goods and Services'}</>,
                                                            <>
                                                                {mpesaConfig?.type === 'paybill' ? 'Business' : 'Till'} number:{' '}
                                                                <span className="sf-mono-tag inline-flex items-center gap-1">
                                                                    {mpesaConfig?.number || '—'}
                                                                    {mpesaConfig?.number && <CopyButton content={mpesaConfig.number} size="xs" />}
                                                                </span>
                                                            </>,
                                                            ...(mpesaConfig?.type === 'paybill' && mpesaConfig.account
                                                                ? [<>Account number: <span className="sf-mono-tag inline-flex items-center gap-1">{mpesaConfig.account}<CopyButton content={mpesaConfig.account} size="xs" /></span></>]
                                                                : []),
                                                            <>
                                                                Amount:{' '}
                                                                <span className="sf-mono-tag inline-flex items-center gap-1 font-semibold">
                                                                    {formatKES(totalKES)}
                                                                    <CopyButton content={String(Math.round(totalKES))} size="xs" />
                                                                </span>
                                                            </>,
                                                            <>Enter your PIN, then paste the code from M-PESA&apos;s message below</>,
                                                        ].map((step, i) => (
                                                            <li key={i} className="flex gap-2.5">
                                                                <span className="flex-shrink-0 w-4 h-4 flex items-center justify-center font-medium rounded-full" style={{ backgroundColor: 'var(--sf-foreground)', color: 'var(--sf-background)', opacity: 0.7, fontSize: '10px' }}>
                                                                    {i + 1}
                                                                </span>
                                                                <span style={SUBTLE}>{step}</span>
                                                            </li>
                                                        ))}
                                                    </ol>
                                                </div>
                                            )}

                                            {darajaState.phase === 'idle' && (
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="mpesa-phone" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                                        <Phone className="w-3 h-3" />
                                                        M-PESA phone number <span className="sf-required">*</span>
                                                    </Label>
                                                    <Input id="mpesa-phone" type="tel" value={guest.mpesaPhone} onChange={setField('mpesaPhone')} placeholder="07XX XXX XXX" inputMode="tel" autoComplete="tel" disabled={isProcessing} />
                                                    {isDaraja && (
                                                        <p className="text-xs" style={SUBTLE}>We&apos;ll send an M-PESA prompt to this number. Enter your PIN to pay.</p>
                                                    )}
                                                </div>
                                            )}

                                            {darajaState.phase === 'idle' && !isDaraja && (
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="mpesa-code" className="text-xs flex items-center gap-1.5" style={SUBTLE}>
                                                        M-PESA code <span className="sf-required">*</span>
                                                    </Label>
                                                    <Input
                                                        id="mpesa-code"
                                                        value={guest.mpesaCode}
                                                        onChange={(e) => setGuest((p) => ({ ...p, mpesaCode: e.target.value.toUpperCase().replace(/\s/g, '') }))}
                                                        placeholder="e.g. QW12ABCDEF"
                                                        maxLength={10}
                                                        autoCapitalize="characters"
                                                        autoComplete="off"
                                                        spellCheck={false}
                                                        className="font-mono"
                                                        disabled={isProcessing}
                                                    />
                                                    <p className="text-xs" style={SUBTLE}>The shop checks the code and confirms your order.</p>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {paymentMethod === 'paypal' && (
                                        <div className="sf-alert-info p-3 text-xs space-y-1 border" style={{ borderColor: 'var(--sf-border)' }}>
                                            <div className="flex items-center gap-2">
                                                <Info className="h-3.5 w-3.5 flex-shrink-0 sf-alert-info-icon" />
                                                <span className="font-medium sf-alert-info-title">Payment in USD</span>
                                            </div>
                                            <p className="sf-alert-info-body pl-5">
                                                You&apos;ll finish on PayPal and be charged about{' '}
                                                <strong style={STRONG}>{formatUSD(totalUSD)}</strong>.
                                            </p>
                                        </div>
                                    )}
                                </section>

                                {error && (
                                    <div
                                        role="alert"
                                        className="flex items-start gap-2 p-3 text-xs border"
                                        style={{
                                            backgroundColor: 'color-mix(in srgb, var(--sf-accent) 8%, var(--sf-background))',
                                            borderColor: 'color-mix(in srgb, var(--sf-accent) 30%, transparent)',
                                            color: 'var(--sf-foreground)',
                                        }}
                                    >
                                        <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" style={{ color: 'var(--sf-accent)' }} />
                                        <span>{error}</span>
                                    </div>
                                )}

                                {darajaState.phase === 'idle' && (
                                    <Button size="lg" className="w-full sf-pill" disabled={isProcessing} onClick={handleCheckout}>
                                        {isProcessing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Placing your order…</> : payLabel}
                                    </Button>
                                )}

                                <p className="text-xs text-center leading-relaxed" style={SUBTLE}>
                                    By placing your order you agree to our{' '}
                                    <Link href="https://spiritb.uk/terms" className="underline underline-offset-2" style={STRONG}>Terms</Link>
                                    {' '}and{' '}
                                    <Link href="https://spiritb.uk/privacy" className="underline underline-offset-2" style={STRONG}>Privacy Policy</Link>
                                </p>
                            </div>
                        )}
                    </div>

                    {/* ── Desktop: the order beside the form, sticky ── */}
                    <aside className="hidden lg:block lg:col-span-5" aria-label="Order summary">
                        <div className="lg:sticky lg:top-24 border p-6" style={{ borderColor: 'var(--sf-border)', backgroundColor: 'color-mix(in srgb, var(--sf-muted) 35%, var(--sf-background))' }}>
                            <h2 className="sf-heading text-lg font-light mb-4" style={STRONG}>Your order</h2>
                            {summary}
                        </div>
                    </aside>
                </div>
            </div>
        </div>
    )
}
