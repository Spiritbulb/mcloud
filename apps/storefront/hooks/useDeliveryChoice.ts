import { useCallback, useEffect, useState } from 'react'
import type { DeliveryZone } from '@mcloud/themes/types'
import { chosenZoneId, zoneStorageKey } from '@mcloud/merchant/delivery-zones-logic'

/**
 * The delivery location the shopper picked on the cart, remembered per store in localStorage like
 * the cart itself, so checkout can show it as one line. Only an id is kept; the price always comes
 * from the zones list (and the server re-reads it at checkout).
 */
export function useDeliveryChoice(storeSlug: string | undefined, zones: readonly DeliveryZone[]) {
    const [stored, setStored] = useState<string | null>(null)

    useEffect(() => {
        if (!storeSlug) return
        try {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser's saved choice once
            setStored(localStorage.getItem(zoneStorageKey(storeSlug)))
        } catch {
            // Storage blocked (private mode): the shopper just picks again.
        }
    }, [storeSlug])

    const setZoneId = useCallback((id: string) => {
        setStored(id)
        if (!storeSlug) return
        try {
            localStorage.setItem(zoneStorageKey(storeSlug), id)
        } catch {
            // Storage blocked: the choice lasts for this page only.
        }
    }, [storeSlug])

    return { zoneId: chosenZoneId(zones, stored), setZoneId }
}
