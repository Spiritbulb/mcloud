// The public store details the cart and checkout need (theme, currency, contact, guest checkout),
// built from what the store layout has already loaded and handed to the browser through
// StoreProvider: no request of their own. Pure.
import { guestCheckoutAllowed } from '@mcloud/merchant/guest-checkout-logic'

export interface StoreInfo {
    themeId: string
    /** The currency the store's prices are in (KES or USD). */
    currency: string
    /** The store's own public contact points (already shown on its site), for checkout's "don't see your area?" line. */
    contact: { email: string | null; whatsapp: string | null }
    /** Whether shoppers may check out without signing in (with an email for the receipt). */
    guestCheckout: boolean
}

export const DEFAULT_STORE_INFO: StoreInfo = { themeId: 'classic', currency: 'KES', contact: { email: null, whatsapp: null }, guestCheckout: true }

export function storeInfoFrom(
    store: { settings: unknown; currency: string | null } | null | undefined,
    themeRowId: string | null | undefined,
): StoreInfo {
    if (!store) return DEFAULT_STORE_INFO
    const settings = (store.settings && typeof store.settings === 'object' && !Array.isArray(store.settings)
        ? store.settings
        : {}) as { themeId?: unknown; contact?: { email?: unknown }; socialLinks?: { whatsapp?: unknown } }
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    return {
        // The theme row wins over the legacy settings key, as the old /info route decided.
        themeId: themeRowId || (typeof settings.themeId === 'string' && settings.themeId) || 'classic',
        currency: store.currency || 'KES',
        contact: { email: str(settings.contact?.email), whatsapp: str(settings.socialLinks?.whatsapp) },
        guestCheckout: guestCheckoutAllowed(store.settings),
    }
}
