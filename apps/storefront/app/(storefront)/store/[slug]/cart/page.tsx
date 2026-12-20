'use client'

import '@/app/(storefront)/store/[slug]/storefront.css'
import { useEffect } from 'react'
import { useCart } from '@/contexts/CartContext'
import { useStoreInfo } from '@/hooks/useStoreInfo'
import { useDeliveryZones } from '@/hooks/useDeliveryZones'
import { useDeliveryChoice } from '@/hooks/useDeliveryChoice'
import ClassicCartPage from '@mcloud/themes/classic/CartPage'
import type { CartOnlyPageProps } from '@mcloud/themes/types'

// The cart lists items, lets the shopper pick a delivery location (so the total is known before they
// are asked to sign in) and hands off to /checkout, which owns payment. The choice is remembered per
// store (useDeliveryChoice) and checkout shows it as one line.
const THEME_COMPONENTS: Record<string, React.ComponentType<CartOnlyPageProps>> = {
    classic: ClassicCartPage,
}

export default function CartPageContainer() {
    const {
        cartItems, loading, updateCartLine, removeFromCart,
        refreshCart, itemLoadingStates, storeSlug,
    } = useCart()
    const { themeId, hasDeliveryZones, currency } = useStoreInfo(storeSlug)
    const { zones } = useDeliveryZones(storeSlug)
    const { zoneId, setZoneId } = useDeliveryChoice(storeSlug, zones)

    const safeCartItems = Array.isArray(cartItems) ? cartItems : []

    useEffect(() => {
        if (!loading && cartItems.length > 0) refreshCart()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const PageComponent = THEME_COMPONENTS[themeId] ?? ClassicCartPage

    return (
        <PageComponent
            storeSlug={storeSlug ?? ''}
            cartItems={safeCartItems}
            loading={loading}
            itemLoadingStates={itemLoadingStates}
            onUpdateQuantity={updateCartLine}
            onRemoveItem={removeFromCart}
            hasDeliveryZones={hasDeliveryZones}
            currency={currency}
            deliveryZones={zones}
            deliveryZoneId={zoneId}
            onSelectZone={setZoneId}
        />
    )
}
