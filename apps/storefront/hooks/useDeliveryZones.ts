import { useEffect, useState } from 'react'
import type { DeliveryZone } from '@mcloud/themes/types'
import { STORE_API } from '@/lib/api-base'

/**
 * The store's delivery locations, for the cart (where the shopper picks one) and checkout. A failed
 * or empty fetch means no picker: checkout then works with deliveryZoneId null, as the route does.
 */
export function useDeliveryZones(storeSlug: string | undefined): { zones: DeliveryZone[]; loaded: boolean } {
    const [state, setState] = useState<{ zones: DeliveryZone[]; loaded: boolean }>({ zones: [], loaded: false })

    useEffect(() => {
        if (!storeSlug) return
        fetch(`${STORE_API}/store/${storeSlug}/delivery-zones`, { credentials: 'include' })
            .then(res => res.json())
            .then(data => setState({ zones: Array.isArray(data.zones) ? data.zones : [], loaded: true }))
            .catch(err => {
                console.error('Failed to load delivery zones', err)
                setState({ zones: [], loaded: true })
            })
    }, [storeSlug])

    return state
}
