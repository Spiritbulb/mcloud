// @route-kind: public — PayPal redirect target; only settles when the captured amount matches the order
// app/api/payments/paypal/capture-order/route.ts  
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient as createServerClient } from '@mcloud/db/server';
import { paypalAmounts, paypalCaptureMatches } from '@mcloud/merchant/payments';
import { notifyPaidOrder } from '@/lib/merchant/notify-paid-order';
import { paypalReturnUrl } from '@/lib/paypal-return';
import { WEB_ORIGIN } from '@/lib/web-origin';

const PAYPAL_BASE = process.env.PAYPAL_MODE === 'live'
  ? 'https://api-m.paypal.com'
  : 'https://api-m.sandbox.paypal.com';

async function getAccessToken(): Promise<string> {
  const credentials = Buffer.from(
    `${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`
  ).toString('base64');

  const res = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!res.ok) throw new Error(`PayPal token error: ${await res.text()}`);
  return (await res.json()).access_token as string;
}

/** The PayPal order as it stands, before any capture: tells us which of our orders it is for. */
async function getPayPalOrder(accessToken: string, paypalOrderId: string) {
  const res = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`PayPal order lookup failed: ${res.status}`);
  return res.json();
}

async function capturePayPalOrder(accessToken: string, paypalOrderId: string) {
  const res = await fetch(
    `${PAYPAL_BASE}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    console.error('PayPal capture error:', errText);
    throw new Error(`Capture failed: ${res.status}`);
  }

  return res.json();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const paypalOrderId = searchParams.get('token');
  const appUrl = WEB_ORIGIN;
  // Every redirect goes to the buyer's store once we know it (web has no cart or order page for shoppers).
  let slug: string | null = null;
  const fail = (reason: string) => NextResponse.redirect(paypalReturnUrl(slug, { ok: false, reason }, appUrl));

  if (!paypalOrderId) return fail('missing_token');

  try {
    // Find our order and its store first, so a refresh after success lands on the order instead of
    // failing a second capture.
    const accessToken = await getAccessToken();
    const paypalOrder = await getPayPalOrder(accessToken, paypalOrderId);
    const referenceId = paypalOrder?.purchase_units?.[0]?.reference_id as string | undefined;
    if (!referenceId) return fail('unknown_order');

    const supabase = await createServerClient();
    const { data: order } = await supabase
      .from('orders')
      .select('id, status, shipping, metadata, store_id, order_number, total, currency, order_items(title, price, quantity), stores(slug)')
      .eq('order_number', referenceId)
      .maybeSingle();

    if (!order) return fail('unknown_order');
    slug = order.stores?.slug ?? null;
    const done = () => NextResponse.redirect(paypalReturnUrl(slug, { ok: true, orderNumber: order.order_number }, appUrl));

    // Already settled (a refresh of this URL, or a retry): nothing to change.
    if (order.status === 'paid') return done();
    // A cancelled, refunded or fulfilled order takes no money.
    if (order.status !== 'pending') return fail('not_payable');

    const captureData = await capturePayPalOrder(accessToken, paypalOrderId);
    if (captureData?.status !== 'COMPLETED') return fail('not_completed');
    if (captureData?.purchase_units?.[0]?.reference_id !== referenceId) return fail('unknown_order');
    const captured = captureData?.purchase_units?.[0]?.payments?.captures?.[0]?.amount;

    const prior = (typeof order.metadata === 'object' && order.metadata ? order.metadata : {}) as Record<string, unknown>;
    const expected = paypalAmounts(
      (order.order_items ?? []).map((i) => ({ title: i.title ?? 'Item', price: Number(i.price), quantity: i.quantity })),
      Number(order.shipping ?? 0),
      order.currency,
    );

    // Only mark paid when PayPal captured what the order costs, in USD. Money was taken
    // either way, so a mismatch is recorded for a human instead of silently dropped.
    if (captured?.currency_code !== 'USD' || !paypalCaptureMatches(captured?.value, expected.totalCents)) {
      console.error('PayPal capture amount mismatch', { referenceId, captured, expectedCents: expected.totalCents });
      await supabase.from('orders').update({
        metadata: {
          ...prior,
          payment_method: 'PayPal',
          payment_status: 'underpaid',
          paypal_order_id: paypalOrderId,
          paypal_captured_amount: captured ?? null,
        },
      }).eq('id', order.id).eq('status', 'pending');
      return fail('amount_mismatch');
    }

    const { data: settled, error } = await supabase
      .from('orders')
      .update({
        fulfillment_status: 'unfulfilled',
        status: 'paid',
        metadata: {
          ...prior,
          payment_method: 'PayPal',
          payment_status: 'completed',
          paypal_order_id: paypalOrderId,
          captured_at: new Date().toISOString(),
        },
      })
      .eq('id', order.id)
      // Only the request that flips a pending order settles it (and notifies the merchant once).
      .eq('status', 'pending')
      .select('id');

    if (error) {
      // PayPal holds the money but the order is not marked paid: never tell the shopper it went through.
      console.error('PayPal captured but the order update failed', { referenceId, paypalOrderId, error });
      return fail('record_failed');
    }
    if (settled?.length) {
      after(() => notifyPaidOrder(order));
      return done();
    }

    // Another request changed the order meanwhile: success only if that one settled it.
    const { data: now } = await supabase.from('orders').select('status').eq('id', order.id).maybeSingle();
    if (now?.status === 'paid') return done();
    console.error('PayPal captured for an order that is no longer pending', { referenceId, paypalOrderId, status: now?.status });
    return fail('not_payable');
  } catch (error) {
    console.error('GET capture-order error:', error);
    return fail('capture_failed');
  }
}
