import { useEffect, useState } from 'react'

export interface StoreInfo {
    themeId: string
    /** The currency the store's prices are in (KES or USD). */
    currency: string
    /** Whether the store has delivery zones, so the cart does not claim shipping is free. */
    hasDeliveryZones: boolean
    contact: { email: string | null; whatsapp: string | null }
    /** Whether shoppers may check out without signing in (with an email for the receipt). */
    guestCheckout: boolean
}

const DEFAULTS: StoreInfo = { themeId: 'classic', currency: 'KES', hasDeliveryZones: false, contact: { email: null, whatsapp: null }, guestCheckout: true }

/** Public presentation info for the cart and checkout, from one request. */
export function useStoreInfo(storeSlug: string | undefined): StoreInfo {
    const [info, setInfo] = useState<StoreInfo>(DEFAULTS)

    useEffect(() => {
        if (!storeSlug) return
        fetch(`/api/store/${storeSlug}/info`)
            .then((res) => res.json())
            .then((data) => {
                if (!data || data.error) return
                setInfo({
                    themeId: typeof data.themeId === 'string' ? data.themeId : DEFAULTS.themeId,
                    currency: typeof data.currency === 'string' ? data.currency : DEFAULTS.currency,
                    hasDeliveryZones: !!data.hasDeliveryZones,
                    contact: {
                        email: data.contact?.email ?? null,
                        whatsapp: data.contact?.whatsapp ?? null,
                    },
                    guestCheckout: data.guestCheckout !== false,
                })
            })
            .catch((err) => console.error('Failed to load store info', err))
    }, [storeSlug])

    return info
}
