// Money display for the cart and checkout. Prices are in the store's currency (KES or USD); M-Pesa is
// charged in shillings and PayPal in dollars, both at the one platform rate in @mcloud/merchant/payments,
// which is also what the servers charge.
import { KES_TO_USD, mpesaAmountDue } from '@mcloud/merchant/payments';

export function formatKES(amount: number): string {
    return `KSh ${amount.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatUSD(amount: number): string {
    return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** An amount in the store's own currency. */
export function formatMoney(amount: number, currency: string | null | undefined): string {
    return (currency ?? '').toUpperCase() === 'USD' ? formatUSD(amount) : formatKES(amount);
}

/** What M-Pesa will ask for: whole shillings, rounded up, exactly as the STK push computes it. */
export function inKes(amount: number, currency: string | null | undefined): number {
    return mpesaAmountDue(amount, currency) ?? Math.ceil(amount);
}

/** What PayPal will be charged, in dollars. */
export function inUsd(amount: number, currency: string | null | undefined): number {
    if ((currency ?? '').toUpperCase() === 'USD') return amount;
    return Math.round(amount * KES_TO_USD * 100) / 100;
}
