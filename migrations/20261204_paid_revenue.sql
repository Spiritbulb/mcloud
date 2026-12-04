-- ============================================================================
-- Revenue counts paid orders only; pending money is reported apart
--
-- get_store_analytics (Analytics page, mobile Today and Analytics):
-- `revenue` was the sum of every order not cancelled or refunded, so unpaid orders
-- (a failed STK push, an abandoned checkout, a manual M-PESA code nobody confirmed)
-- counted as money earned. Across the platform that was KES 293,852 pending against
-- KES 17,026 paid (2026-12-04).
--
-- Now, in totals, previous and each series day:
--   revenue          paid orders only
--   pending_revenue  orders neither paid nor cancelled/refunded (status pending)
--   pending_orders   their count (totals only)
-- `orders` and the funnel still count every placed order that isn't cancelled or
-- refunded, and top_products still ranks them, so a store sees what was ordered;
-- the screens show pending money next to revenue so the merchant settles it from
-- the Orders tab (mark paid, or cancel).
--
-- store_overview_totals (store Overview, "Revenue · All time"): `revenue_total` was
-- every order of ANY status, cancelled and refunded included. It now counts paid
-- orders, matching the Overview's own 14-day trend (overview-series.ts) and the
-- Orders tab; pending_revenue / pending_orders are added beside it. order_count is
-- unchanged.
--
-- Additive for the apps: the revenue keys keep their names and types, the new keys
-- are optional to readers. Bodies otherwise identical to
-- 20261023d_restore_store_analytics.sql and 20261118_store_overview_totals.sql.
-- Idempotent.
-- ============================================================================

create or replace function public.get_store_analytics(
  p_store_id uuid,
  p_start    timestamptz,
  p_end      timestamptz
)
returns jsonb
language plpgsql
stable
security invoker
as $$
declare
  v_len      interval := p_end - p_start;
  v_prev_start timestamptz := p_start - (p_end - p_start);
  v_result   jsonb;
begin
  with
  ev as (
    select event, device_type, referrer, country_code,
           utm_source, session_id, created_at
    from store_analytics
    where store_id = p_store_id
      and created_at >= p_start
      and created_at <  p_end
  ),
  ord as (
    select total, status, created_at
    from orders
    where store_id = p_store_id
      and created_at >= p_start
      and created_at <  p_end
      and status not in ('cancelled', 'refunded')
  ),
  prev_ev as (
    select event from store_analytics
    where store_id = p_store_id
      and created_at >= v_prev_start
      and created_at <  p_start
  ),
  prev_ord as (
    select total, status from orders
    where store_id = p_store_id
      and created_at >= v_prev_start
      and created_at <  p_start
      and status not in ('cancelled', 'refunded')
  ),
  days as (
    select generate_series(
      date_trunc('day', p_start),
      date_trunc('day', p_end - interval '1 second'),
      interval '1 day'
    ) as day
  ),
  views_by_day as (
    select date_trunc('day', created_at) as day, count(*) as views
    from ev where event = 'view'
    group by 1
  ),
  orders_by_day as (
    select date_trunc('day', created_at) as day,
           count(*) as orders,
           coalesce(sum(total) filter (where status = 'paid'), 0) as revenue,
           coalesce(sum(total) filter (where status <> 'paid'), 0) as pending_revenue
    from ord group by 1
  ),
  -- ── Funnel ───────────────────────────────────────────────────────────────
  -- views / add_to_carts / checkouts come from events; orders comes from the
  -- orders table (authoritative), so the funnel can no longer show a step
  -- larger than reality or an order count of 0 while revenue exists.
  funnel as (
    select
      (select count(*) filter (where event = 'view')             from ev) as views,
      (select count(*) filter (where event = 'add_to_cart')      from ev) as add_to_carts,
      (select count(*) filter (where event = 'checkout_started') from ev) as checkouts,
      (select count(*) from ord)                                          as orders
  ),
  by_device as (
    select coalesce(device_type, 'unknown') as key, count(*) as value
    from ev where event = 'view'
    group by 1 order by 2 desc
  ),
  by_source as (
    select
      coalesce(
        nullif(utm_source, ''),
        nullif(split_part(split_part(referrer, '://', 2), '/', 1), ''),
        'direct'
      ) as key,
      count(*) as value
    from ev where event = 'view'
    group by 1 order by 2 desc limit 10
  ),
  by_country as (
    select coalesce(nullif(country_code, ''), 'unknown') as key, count(*) as value
    from ev where event = 'view'
    group by 1 order by 2 desc limit 10
  ),
  top_products as (
    select p.id, p.name, p.images,
           sum(oi.total)    as revenue,
           sum(oi.quantity) as units_sold
    from order_items oi
    join orders o   on o.id = oi.order_id
    join products p on p.id = oi.product_id
    where o.store_id = p_store_id
      and o.created_at >= p_start
      and o.created_at <  p_end
      and o.status not in ('cancelled', 'refunded')
    group by p.id, p.name, p.images
    order by revenue desc
    limit 5
  )
  select jsonb_build_object(
    'range', jsonb_build_object('start', p_start, 'end', p_end),
    'totals', jsonb_build_object(
      'views',     (select count(*) from ev where event = 'view'),
      'orders',    (select count(*) from ord),
      'revenue',   (select coalesce(sum(total) filter (where status = 'paid'), 0) from ord),
      'pending_revenue', (select coalesce(sum(total) filter (where status <> 'paid'), 0) from ord),
      'pending_orders',  (select count(*) filter (where status <> 'paid') from ord),
      'add_to_carts', (select count(*) from ev where event = 'add_to_cart'),
      'unique_visitors', (select count(distinct session_id) from ev where session_id is not null)
    ),
    'previous', jsonb_build_object(
      'views',   (select count(*) from prev_ev where event = 'view'),
      'orders',  (select count(*) from prev_ord),
      'revenue', (select coalesce(sum(total) filter (where status = 'paid'), 0) from prev_ord),
      'pending_revenue', (select coalesce(sum(total) filter (where status <> 'paid'), 0) from prev_ord)
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date',    to_char(d.day, 'YYYY-MM-DD'),
        'views',   coalesce(v.views, 0),
        'orders',  coalesce(o.orders, 0),
        'revenue', coalesce(o.revenue, 0),
        'pending_revenue', coalesce(o.pending_revenue, 0)
      ) order by d.day), '[]'::jsonb)
      from days d
      left join views_by_day  v on v.day = d.day
      left join orders_by_day o on o.day = d.day
    ),
    'funnel', (select to_jsonb(f) from funnel f),
    'by_device',  (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from by_device d),
    'by_source',  (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from by_source s),
    'by_country', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from by_country c),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'name', name,
        'image_url', case when jsonb_typeof(images) = 'array'
                          then coalesce(images->0->>'url', images->>0) end,
        'revenue', revenue, 'units_sold', units_sold
      )), '[]'::jsonb) from top_products
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_store_analytics(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_store_analytics(uuid, timestamptz, timestamptz) to service_role;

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
    'total_raised',  (select coalesce(sum(total), 0) from orders
                       where store_id = p_store_id
                         and metadata->>'isDonation' = 'true'
                         and metadata->>'payment_status' = 'completed'),
    'donation_count', (select count(*) from orders
                       where store_id = p_store_id
                         and metadata->>'isDonation' = 'true'
                         and metadata->>'payment_status' = 'completed'),
    'raised_by_campaign', (select coalesce(jsonb_object_agg(cid, amount), '{}'::jsonb)
                       from (select metadata->>'campaignId' as cid, sum(coalesce(total, 0)) as amount
                               from orders
                              where store_id = p_store_id
                                and metadata->>'isDonation' = 'true'
                                and metadata->>'payment_status' = 'completed'
                                and jsonb_typeof(metadata->'campaignId') = 'string'
                              group by 1) c),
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
