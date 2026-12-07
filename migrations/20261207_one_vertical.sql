-- ============================================================================
-- One vertical: every store is a shop
--
-- The `ngo` and `events` verticals are gone from the code (2026-12-07,
-- docs/superpowers/specs/2026-12-07-one-vertical-design.md). This file:
--
-- 1. Deletes the two hand-made NGO sites, `spiritbulb-foundation` and `kfs`, through
--    delete_store_cascade, the same path as deleting any store. Only those two slugs, and only
--    while they are still typed `ngo`. On 2026-12-07 they held 1 order (no items, payments or
--    other children), 3 customers, 2 members, 1 integration and 1 theme row. A row in another
--    store that points at them (an order of one of their customers, say) fails its foreign key
--    and rolls the whole file back instead of being deleted.
-- 2. Redefines store_overview_totals without the donation keys (total_raised,
--    donation_count, raised_by_campaign). Otherwise identical to
--    20261204_paid_revenue.sql. Apply only after the code that stopped reading
--    them is deployed.
-- 3. Allows only `shop` in stores.type, and makes it the default.
--
-- Idempotent: a second run deletes nothing and leaves the function and the
-- constraint as they are.
-- ============================================================================

do $$
declare
  v_id uuid;
begin
  for v_id in
    select id from stores
     where slug in ('spiritbulb-foundation', 'kfs') and type = 'ngo'
  loop
    -- The one store-delete path (20261108_close_org_and_delete_personal_stores.sql): every child
    -- table in order, refuses on unpaid Reach payouts, and keeps the org's wallet history.
    perform delete_store_cascade(v_id);
  end loop;
end
$$;

create or replace function public.store_overview_totals(
  p_store_id uuid,
  p_since    timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'order_count',   (select count(*) from orders where store_id = p_store_id),
    'revenue_total', (select coalesce(sum(total), 0) from orders where store_id = p_store_id and status = 'paid'),
    'pending_revenue', (select coalesce(sum(total), 0) from orders
                         where store_id = p_store_id and status not in ('paid', 'cancelled', 'refunded')),
    'pending_orders', (select count(*) from orders
                        where store_id = p_store_id and status not in ('paid', 'cancelled', 'refunded')),
    'events', (select jsonb_build_object(
                 'view',             count(*) filter (where event = 'view'),
                 'add_to_cart',      count(*) filter (where event = 'add_to_cart'),
                 'checkout_started', count(*) filter (where event = 'checkout_started'),
                 'order_placed',     count(*) filter (where event = 'order_placed'))
               from store_analytics
              where store_id = p_store_id and created_at >= p_since)
  );
$$;

revoke all on function public.store_overview_totals(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.store_overview_totals(uuid, timestamptz) to service_role;

alter table public.stores alter column type set default 'shop';
alter table public.stores drop constraint if exists stores_type_shop;
alter table public.stores add constraint stores_type_shop check (type = 'shop');
