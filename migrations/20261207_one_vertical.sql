-- ============================================================================
-- One vertical: every store is a shop
--
-- The `ngo` and `events` verticals are gone from the code (2026-12-07,
-- docs/superpowers/specs/2026-12-07-one-vertical-design.md). This file:
--
-- 1. Deletes the two hand-made NGO sites, `spiritbulb-foundation` and `kfs`, and
--    every row that references them. Only those two slugs, and only while they
--    are still typed `ngo`. On 2026-12-07 they held 1 order (no items, payments
--    or other children), 3 customers, 2 members, 1 integration and 1 theme row.
--    Every foreign key to stores is NO ACTION except reach_vendors (SET NULL), so
--    a referencing row this file misses fails the delete and rolls it all back.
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
  v_ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_ids
    from stores
   where slug in ('spiritbulb-foundation', 'kfs') and type = 'ngo';

  if cardinality(v_ids) = 0 then
    return;
  end if;

  -- Children of the stores' orders and customers.
  delete from order_items          where order_id in (select id from orders where store_id = any(v_ids));
  delete from payment_links        where order_id in (select id from orders where store_id = any(v_ids));
  delete from payment_transactions where order_id in (select id from orders where store_id = any(v_ids));
  delete from whatsapp_messages    where order_id in (select id from orders where store_id = any(v_ids));
  delete from store_analytics      where order_id in (select id from orders where store_id = any(v_ids));
  delete from product_reviews      where order_id in (select id from orders where store_id = any(v_ids));
  delete from product_reviews      where customer_id in (select id from customers where store_id = any(v_ids));
  delete from whatsapp_conversations where customer_id in (select id from customers where store_id = any(v_ids));
  delete from wishlists            where customer_id in (select id from customers where store_id = any(v_ids));
  delete from orders               where customer_id in (select id from customers where store_id = any(v_ids));

  -- Every table with a foreign key to stores (pg_constraint, 2026-12-07).
  delete from api_keys              where store_id = any(v_ids);
  delete from blog_authors          where store_id = any(v_ids);
  delete from blog_posts            where store_id = any(v_ids);
  delete from collections           where store_id = any(v_ids);
  delete from contact_submissions   where store_id = any(v_ids);
  delete from delivery_options      where store_id = any(v_ids);
  delete from delivery_zones        where store_id = any(v_ids);
  delete from discount_codes        where store_id = any(v_ids);
  delete from pages                 where store_id = any(v_ids);
  delete from payment_links         where store_id = any(v_ids);
  delete from payment_transactions  where store_id = any(v_ids);
  delete from product_reviews       where store_id = any(v_ids);
  delete from wishlists             where store_id = any(v_ids);
  delete from whatsapp_conversations where store_id = any(v_ids);
  delete from store_analytics       where store_id = any(v_ids);
  delete from orders                where store_id = any(v_ids);
  delete from customers             where store_id = any(v_ids);
  delete from products              where store_id = any(v_ids);
  delete from services              where store_id = any(v_ids);
  delete from store_integrations    where store_id = any(v_ids);
  delete from store_invites         where store_id = any(v_ids);
  delete from store_join_requests   where store_id = any(v_ids);
  delete from store_members         where store_id = any(v_ids);
  delete from store_subscriptions   where store_id = any(v_ids);
  delete from store_themes          where store_id = any(v_ids);
  delete from store_visits          where store_id = any(v_ids);
  delete from wallet_ledger_entries where store_id = any(v_ids);
  delete from webhook_logs          where store_id = any(v_ids);
  -- reach_vendors.store_id is ON DELETE SET NULL: left to the foreign key.

  delete from stores where id = any(v_ids);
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
