-- One order per checkout attempt (SPI-10: duplicate orders on checkout retry).
--
-- Both checkouts store the shopper's idempotency key in orders.metadata->>'idempotency_key' and look
-- it up before inserting: the web storefront (apps/storefront/lib/orders.ts) and the Reach app
-- (apps/web/lib/reach/checkout.ts). A lookup alone lets two simultaneous requests with the same key
-- (a double tap, or a retry fired while the first request is still running) both insert. This
-- index makes the second insert fail with 23505; both checkouts catch that and return the first
-- order instead. It also makes the lookup an index read.
--
-- Orders without a key (manual orders, older Reach orders) are not covered and unaffected.
--
-- If this fails with "could not create unique index", two orders in one store already share a key
-- (a race that happened before this fix). List them with:
--   select store_id, metadata->>'idempotency_key' as key, array_agg(order_number order by created_at)
--   from public.orders where metadata->>'idempotency_key' is not null
--   group by 1, 2 having count(*) > 1;
-- and clear the key on the later, unpaid duplicate before running this again. Idempotent.
create unique index if not exists orders_store_idempotency_key_uniq
  on public.orders (store_id, (metadata->>'idempotency_key'))
  where metadata->>'idempotency_key' is not null;
