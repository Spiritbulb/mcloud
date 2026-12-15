// @route-kind: public — buyer-initiated; order, store, phone and amount are verified against the stored order
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { mpesaAmountDue, normalizeKenyanPhone, orderIsPayable, stkPushWait } from '@mcloud/merchant/payments'
import { mpesaCallbackUrl } from '@mcloud/merchant/deploy-env'
import { initiateStkPush } from '@/lib/palpluss'
import { ensureChannel, palplussSpecForStore } from '@/lib/palpluss-store-payments'

const DARAJA_BASE = process.env.DARAJA_ENV === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke'

async function getDarajaToken(consumerKey: string, consumerSecret: string): Promise<string> {
    const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')
    const res = await fetch(`${DARAJA_BASE}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${credentials}` },
    })
    if (!res.ok) throw new Error(`Daraja auth failed: ${res.status}`)
    const data = await res.json()
    return data.access_token
}

export async function POST(req: NextRequest) {
    try {
        // `amount` from the client is deliberately ignored: the charge is the stored order total.
        const { storeSlug, phone, orderId } = await req.json()

        const normalizedPhone = normalizeKenyanPhone(phone)
        if (typeof storeSlug !== 'string' || typeof orderId !== 'string' || !orderId || !normalizedPhone) {
            return NextResponse.json({ success: false, error: 'Missing or invalid fields' }, { status: 400 })
        }

        const supabase = await createClient()

        const { data: store } = await supabase
            .from('stores')
            .select('id')
            .eq('slug', storeSlug)
            .single()

        if (!store) return NextResponse.json({ success: false, error: 'Store not found' }, { status: 404 })

        // `orderId` is the order NUMBER the checkout returned; scoping by store stops one
        // store's credentials being used to charge another store's order.
        const { data: order } = await supabase
            .from('orders')
            .select('id, status, total, currency, customer_phone, metadata')
            .eq('store_id', store.id)
            .eq('order_number', orderId)
            .maybeSingle()

        if (!order) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 })
        if (!orderIsPayable(order)) {
            return NextResponse.json({ success: false, error: 'Order is not awaiting payment' }, { status: 409 })
        }
        // In shillings: a USD order is converted at the platform rate (payments.ts).
        const amountKes = mpesaAmountDue(order.total, order.currency)
        if (amountKes === null) {
            return NextResponse.json({ success: false, error: 'This order cannot be paid with M-PESA' }, { status: 409 })
        }
        // Only the number the order was placed with may be prompted.
        if (normalizeKenyanPhone(order.customer_phone) !== normalizedPhone) {
            return NextResponse.json({ success: false, error: 'Phone does not match the order' }, { status: 403 })
        }
        const readMeta = (typeof order.metadata === 'object' && order.metadata ? order.metadata : {}) as Record<string, any>
        // A second prompt for the same order within a minute is refused, so the route cannot be used
        // to spam a phone, and a double tap cannot send two prompts (stkPushWait).
        if (stkPushWait(readMeta)) {
            return NextResponse.json({ success: false, error: 'A payment prompt was just sent. Wait a minute to retry.' }, { status: 429 })
        }
        // Claim the order before calling the provider: only the request whose compare-and-set on
        // stk_claim wins sends a prompt. Two prompts for one order meant the first one's callback
        // could no longer find the order (its checkout id was overwritten), so a paid prompt could
        // be left unmatched (SPI-10).
        const claim = crypto.randomUUID()
        const orderMeta = { ...readMeta, stk_claim: claim, stk_claimed_at: new Date().toISOString() }
        const claimQuery = supabase.from('orders').update({ metadata: orderMeta }).eq('id', order.id).eq('status', 'pending')
        const { data: claimed } = await (readMeta.stk_claim
            ? claimQuery.eq('metadata->>stk_claim', String(readMeta.stk_claim))
            : claimQuery.is('metadata->>stk_claim', null)
        ).select('id')
        if (!claimed?.length) {
            return NextResponse.json({ success: false, error: 'A payment prompt was just sent. Wait a minute to retry.' }, { status: 429 })
        }
        // A prompt that never went out frees the order at once, so the shopper can try again.
        const releaseClaim = () =>
            supabase.from('orders').update({ metadata: { ...orderMeta, stk_claimed_at: null } })
                .eq('id', order.id).eq('metadata->>stk_claim', claim)

        // Pro stores without their own Daraja keys are charged through PalPluss, straight to the
        // merchant's till or paybill. Null (switch off, not Pro, no details, or working Daraja)
        // falls through to the Daraja path below, exactly as before.
        const palplussSpec = await palplussSpecForStore(supabase, store.id)
        if (palplussSpec) {
            const appUrl = process.env.NEXT_PUBLIC_ADMIN_ORIGIN
            if (!appUrl) {
                await releaseClaim()
                return NextResponse.json({ success: false, error: 'Server misconfigured' }, { status: 500 })
            }
            try {
                const channelId = await ensureChannel(store.id, palplussSpec)
                const stk = await initiateStkPush({
                    amountKes,
                    phone: normalizedPhone,
                    accountReference: orderId.slice(0, 12), // <= 12, on the shopper's statement
                    transactionDesc: orderId.slice(0, 13), // <= 13, on the PIN prompt
                    callbackUrl: `${appUrl}/api/webhooks/palpluss/store`,
                    channelId,
                    key: 'store',
                })
                // The transaction id is what the webhook and the status poll match on. It stays on the
                // server: the browser only ever gets the order number back.
                await supabase.from('orders').update({
                    metadata: {
                        ...orderMeta,
                        palpluss_transaction_id: stk.transactionId,
                        palpluss_channel_id: channelId,
                        palpluss_pushed_at: new Date().toISOString(),
                        payment_method: 'palpluss',
                        payment_status: 'pending',
                    },
                }).eq('id', order.id)
                return NextResponse.json({
                    success: true,
                    checkoutRequestId: orderId,
                    customerMessage: 'Check your phone and enter your M-PESA PIN.',
                })
            } catch (e) {
                console.error('PalPluss store STK push failed', e)
                await releaseClaim()
                return NextResponse.json({ success: false, error: 'Could not start the M-PESA prompt. Please try again.' }, { status: 502 })
            }
        }

        const { data: integration } = await supabase
            .from('store_integrations')
            .select('config, is_active')
            .eq('store_id', store.id)
            .eq('provider', 'mpesa')
            .single()

        if (!integration?.is_active) {
            await releaseClaim()
            return NextResponse.json({ success: false, error: 'M-PESA not enabled for this store' }, { status: 400 })
        }

        const cfg = integration.config as Record<string, any>
        if (!cfg?.darajaEnabled || !cfg?.consumerKey || !cfg?.consumerSecret || !cfg?.passkey || !cfg?.shortcode) {
            await releaseClaim()
            return NextResponse.json({ success: false, error: 'Daraja not fully configured for this store' }, { status: 400 })
        }

        let token: string
        try {
            token = await getDarajaToken(cfg.consumerKey, cfg.consumerSecret)
        } catch (e) {
            await releaseClaim()
            throw e
        }

        const timestamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)
        const password = Buffer.from(`${cfg.shortcode}${cfg.passkey}${timestamp}`).toString('base64')

        const callbackUrl = mpesaCallbackUrl(process.env.NEXT_PUBLIC_ADMIN_ORIGIN)

        const body = {
            BusinessShortCode: cfg.shortcode,
            Password: password,
            Timestamp: timestamp,
            TransactionType: cfg.mpesa_type === 'paybill' ? 'CustomerPayBillOnline' : 'CustomerBuyGoodsOnline',
            Amount: amountKes,
            PartyA: normalizedPhone,
            PartyB: cfg.shortcode,
            PhoneNumber: normalizedPhone,
            CallBackURL: callbackUrl,
            AccountReference: orderId.slice(0, 12),
            TransactionDesc: `Order ${orderId.slice(0, 12)}`,
        }

        const stkRes = await fetch(`${DARAJA_BASE}/mpesa/stkpush/v1/processrequest`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        })

        const stkData = await stkRes.json()

        if (!stkRes.ok || stkData.ResponseCode !== '0') {
            console.error('STK push error:', stkData)
            await releaseClaim()
            return NextResponse.json({
                success: false,
                error: stkData.errorMessage || stkData.ResultDesc || 'STK push failed',
            }, { status: 502 })
        }

        // Record the CheckoutRequestID so the callback can match it back to this order.
        await supabase.from('orders').update({
            metadata: {
                ...orderMeta,
                daraja_checkout_request_id: stkData.CheckoutRequestID,
                daraja_pushed_at: new Date().toISOString(),
                payment_method: 'daraja',
                payment_status: 'pending',
            },
        }).eq('id', order.id)

        return NextResponse.json({
            success: true,
            checkoutRequestId: stkData.CheckoutRequestID,
            customerMessage: stkData.CustomerMessage,
        })

    } catch (error) {
        console.error('STK push error:', error)
        return NextResponse.json({
            success: false,
            error: error instanceof Error ? error.message : 'Server error',
        }, { status: 500 })
    }
}
