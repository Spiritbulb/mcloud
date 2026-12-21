import { useStoreContext } from '@/contexts/StoreContext'
import type { StoreInfo } from '@/lib/store-info-logic'

export type { StoreInfo }

/** Theme, currency, contact and guest checkout for the cart and checkout, from the store layout (no request). */
export function useStoreInfo(): StoreInfo {
    return useStoreContext().info
}
