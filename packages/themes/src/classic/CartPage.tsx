'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Minus, Trash2, ShoppingBag, ChevronLeft } from 'lucide-react'
import { imageOrNull } from '../image-logic'
import { formatMoney } from '../../../../apps/storefront/lib/currency'
import { cartNeedsZone, cartShippingLabel } from '../../../../apps/storefront/lib/delivery-zones-logic'
import { useStoreHref } from '../../../../apps/storefront/contexts/StoreContext'
import { cartLineName } from '../../../../apps/storefront/lib/checkout-details-logic'
import { Button } from '@mcloud/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@mcloud/ui/card'
import type { CartOnlyPageProps } from '../types'

export default function ClassicCartPage({
    storeSlug,
    cartItems,
    loading,
    itemLoadingStates,
    onUpdateQuantity,
    onRemoveItem,
    hasDeliveryZones,
    currency = 'KES',
    deliveryZones = [],
    deliveryZoneId = null,
    onSelectZone,
}: CartOnlyPageProps) {
    const router = useRouter()
    // Host-aware: bare paths on a custom domain, /store/{slug}/... on the platform host.
    const href = useStoreHref()

    const subtotal = cartItems.reduce((s, i) => s + i.price * i.quantity, 0)
    const zonesExist = deliveryZones.length > 0 || !!hasDeliveryZones
    const zone = deliveryZones.find((z) => z.id === deliveryZoneId && z.available) ?? null
    const shipping = zone?.rate ?? 0
    const total = subtotal + shipping
    // With locations to choose from, checkout waits for one, so the total the shopper sees here is the
    // one they pay. (While the list is still loading there is nothing to pick yet.)
    const needsZone = cartNeedsZone(deliveryZones, deliveryZoneId)

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-10 h-10 animate-spin" style={{ color: 'var(--sf-foreground)', opacity: 0.4 }} />
            </div>
        )
    }

    if (cartItems.length === 0) {
        return (
            <div className="min-h-screen flex items-center justify-center px-4">
                <div className="text-center space-y-4 max-w-sm w-full">
                    <div className="w-16 h-16 flex items-center justify-center mx-auto" style={{ backgroundColor: 'var(--sf-muted)' }}>
                        <ShoppingBag className="w-8 h-8" style={{ color: 'var(--sf-foreground)', opacity: 0.3 }} />
                    </div>
                    <h3 className="sf-heading text-2xl font-light">Your cart is empty</h3>
                    <p className="text-sm font-light" style={{ color: 'var(--sf-foreground-subtle)' }}>
                        Discover our amazing collection of products.
                    </p>
                    <button
                        className="sf-btn-primary inline-flex items-center gap-2 px-6 py-3 text-sm mt-2"
                        onClick={() => router.push(href('/products'))}
                    >
                        <ShoppingBag className="h-4 w-4" />
                        Start Shopping
                    </button>
                </div>
            </div>
        )
    }

    const checkoutLabel = needsZone ? 'Choose a delivery location' : 'Checkout'
    const goCheckout = () => router.push(href('/checkout'))

    return (
        // Bottom padding on phones leaves room for the pinned total bar.
        <div className="min-h-screen pb-28 lg:pb-0">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-10">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">

                    {/* ── Cart items: first on every screen ── */}
                    <div className="lg:col-span-7 xl:col-span-8 space-y-2">
                        <div className="flex items-center justify-between mb-4">
                            <h1 className="sf-heading text-2xl font-light">
                                Cart
                                <span className="text-base ml-2 font-normal" style={{ color: 'var(--sf-foreground-subtle)' }}>
                                    ({cartItems.length} {cartItems.length === 1 ? 'item' : 'items'})
                                </span>
                            </h1>
                            <Link
                                href={href('/products')}
                                className="inline-flex items-center gap-1 text-sm hover:underline underline-offset-4"
                                style={{ color: 'var(--sf-foreground-subtle)' }}
                            >
                                <ChevronLeft className="w-4 h-4" />
                                Continue shopping
                            </Link>
                        </div>

                        <div className="sf-card divide-y divide-(--sf-border)" style={{ border: '1px solid var(--sf-border)' }}>
                            {cartItems.map((item) => {
                                const name = cartLineName(item.name)
                                const productHref = item.slug ? href(`/${item.slug}`) : null
                                const busy = !!itemLoadingStates[item.variantId]
                                const image = (
                                    <div
                                        className="relative flex-shrink-0 w-20 h-20 sm:w-24 sm:h-24 overflow-hidden"
                                        style={{ backgroundColor: 'var(--sf-muted)' }}
                                    >
                                        {imageOrNull(item.image) ? (
                                            <img src={imageOrNull(item.image)!} alt={name} className="object-cover w-full h-full" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center">
                                                <ShoppingBag className="sf-product-card__bag-icon" aria-hidden />
                                            </div>
                                        )}
                                    </div>
                                )
                                return (
                                    <div key={item.variantId} className="p-4 sm:p-5 sf-cart-row transition-colors">
                                        <div className="flex gap-4">
                                            {productHref ? <Link href={productHref} tabIndex={-1} aria-hidden>{image}</Link> : image}
                                            <div className="flex-1 min-w-0 space-y-1">
                                                <div className="flex items-start justify-between gap-2">
                                                    <h3 className="text-sm sm:text-base font-normal line-clamp-2 leading-snug" style={{ color: 'var(--sf-foreground)' }}>
                                                        {productHref ? (
                                                            <Link href={productHref} className="hover:underline underline-offset-4">{name}</Link>
                                                        ) : name}
                                                    </h3>
                                                    <button
                                                        type="button"
                                                        onClick={() => onRemoveItem(item.variantId)}
                                                        disabled={busy}
                                                        className="sf-plain flex-shrink-0 p-1 transition-opacity hover:opacity-100 disabled:opacity-30"
                                                        aria-label={`Remove ${name}`}
                                                        style={{ color: 'var(--sf-foreground)', opacity: 0.45 }}
                                                    >
                                                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                                    </button>
                                                </div>
                                                {item.quantity > 1 && (
                                                    <p className="text-xs" style={{ color: 'var(--sf-foreground-subtle)' }}>
                                                        {formatMoney(item.price, currency)} each
                                                    </p>
                                                )}
                                                <div className="flex items-center justify-between pt-2 gap-4 flex-wrap">
                                                    <div className="inline-flex items-center" style={{ border: '1px solid var(--sf-border-strong)' }}>
                                                        {/* At one, minus removes the line (Baymard): no greyed-out dead end. */}
                                                        <button
                                                            type="button"
                                                            className="sf-plain w-9 h-9 flex items-center justify-center disabled:opacity-30"
                                                            style={{ color: 'var(--sf-foreground)' }}
                                                            onClick={() => (item.quantity <= 1 ? onRemoveItem(item.variantId) : onUpdateQuantity(item.variantId, item.quantity - 1))}
                                                            disabled={busy}
                                                            aria-label={item.quantity <= 1 ? `Remove ${name}` : 'Decrease quantity'}
                                                        >
                                                            {item.quantity <= 1 ? <Trash2 className="h-3.5 w-3.5" /> : <Minus className="h-3 w-3" />}
                                                        </button>
                                                        <span className="w-9 text-center text-sm tabular-nums select-none" style={{ color: 'var(--sf-foreground)' }} aria-live="polite">
                                                            {item.quantity}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="sf-plain w-9 h-9 flex items-center justify-center disabled:opacity-30"
                                                            style={{ color: 'var(--sf-foreground)' }}
                                                            onClick={() => onUpdateQuantity(item.variantId, item.quantity + 1)}
                                                            disabled={busy}
                                                            aria-label="Increase quantity"
                                                        >
                                                            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                                                        </button>
                                                    </div>
                                                    <div className="text-base font-light" style={{ color: 'var(--sf-foreground)' }}>
                                                        {formatMoney(item.price * item.quantity, currency)}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>

                    {/* ── Order summary: under the items on phones, beside them (sticky) on desktop ── */}
                    <div className="lg:col-span-5 xl:col-span-4">
                        <div className="lg:sticky lg:top-24 space-y-4">
                            <Card className="sf-card">
                                <CardHeader className="px-5 pb-3">
                                    <CardTitle className="sf-heading text-lg font-light" style={{ color: 'var(--sf-foreground)' }}>
                                        Order Summary
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="px-5 pb-5 space-y-3">
                                    <div className="flex justify-between text-sm" style={{ color: 'var(--sf-foreground-subtle)' }}>
                                        <span>Subtotal</span>
                                        <span style={{ color: 'var(--sf-foreground)' }}>{formatMoney(subtotal, currency)}</span>
                                    </div>
                                    {deliveryZones.length > 0 && (
                                        <div className="space-y-2 pt-1">
                                            <p className="text-xs uppercase tracking-wider" style={{ color: 'var(--sf-foreground-subtle)' }}>
                                                Delivery location
                                            </p>
                                            <div className="space-y-1.5" role="radiogroup" aria-label="Delivery location">
                                                {deliveryZones.map((z) => (
                                                    <button
                                                        key={z.id}
                                                        type="button"
                                                        role="radio"
                                                        aria-checked={deliveryZoneId === z.id}
                                                        disabled={!z.available}
                                                        onClick={() => onSelectZone?.(z.id)}
                                                        className={`w-full flex items-center justify-between px-3 py-2.5 text-sm border transition-colors sf-pill ${deliveryZoneId === z.id ? 'sf-pill-active' : 'sf-pill-inactive'}`}
                                                        style={{ opacity: z.available ? 1 : 0.45, cursor: z.available ? 'pointer' : 'not-allowed' }}
                                                    >
                                                        <span>{z.location_name}</span>
                                                        <span>{z.available ? formatMoney(z.rate, currency) : 'Unavailable'}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex justify-between text-sm" style={{ color: 'var(--sf-foreground-subtle)' }}>
                                        <span>Delivery</span>
                                        <span style={{ color: 'var(--sf-foreground)' }}>
                                            {cartShippingLabel(zonesExist, zone ? formatMoney(zone.rate, currency) : null)}
                                        </span>
                                    </div>
                                    <div style={{ height: '1px', backgroundColor: 'var(--sf-border)' }} />
                                    <div className="flex justify-between items-baseline">
                                        <span className="text-sm" style={{ color: 'var(--sf-foreground)' }}>Total</span>
                                        <span className="sf-heading text-2xl font-light" style={{ color: 'var(--sf-foreground)' }}>
                                            {formatMoney(total, currency)}
                                        </span>
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Desktop button; phones use the pinned bar below. */}
                            <Button size="lg" className="hidden lg:flex w-full sf-btn-primary" disabled={needsZone} onClick={goCheckout}>
                                {checkoutLabel}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Phones: total and checkout pinned to the bottom of the screen ── */}
            <div
                className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-3"
                style={{
                    backgroundColor: 'var(--sf-background)',
                    borderColor: 'var(--sf-border)',
                    paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))',
                }}
            >
                <div className="flex items-center gap-4">
                    <div className="min-w-0">
                        <p className="text-xs" style={{ color: 'var(--sf-foreground-subtle)' }}>
                            Total{zone ? ' incl. delivery' : ''}
                        </p>
                        <p className="sf-heading text-xl font-light leading-tight" style={{ color: 'var(--sf-foreground)' }}>
                            {formatMoney(total, currency)}
                        </p>
                    </div>
                    <Button size="lg" className="flex-1 sf-btn-primary" disabled={needsZone} onClick={goCheckout}>
                        {checkoutLabel}
                    </Button>
                </div>
            </div>
        </div>
    )
}
