-- The store Overview's "top product this month", summed in Postgres. The app used to read every
-- order line since the month began and add them up itself, which PostgREST's row cap (1000) cut short
-- on a busy store, silently picking the wrong product. Cancelled and refunded orders do not count.
-- A line's revenue is its total, else price x quantity (as the app computed it).

create or replace function public.store_top_product(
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
    'id',          p.id,
    'name',        p.name,
    'first_image', p.images -> 0,
    'revenue',     t.revenue,
    'units_sold',  t.units
  )
  from (
    select oi.product_id,
           sum(coalesce(oi.total, oi.price * oi.quantity)) as revenue,
           sum(coalesce(oi.quantity, 0))                  as units
      from order_items oi
      join orders o on o.id = oi.order_id
     where o.store_id = p_store_id
       and o.created_at >= p_since
       and o.status not in ('cancelled', 'refunded')
       and oi.product_id is not null
     group by oi.product_id
     order by revenue desc
     limit 1
  ) t
  join products p on p.id = t.product_id;
$$;

revoke all on function public.store_top_product(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.store_top_product(uuid, timestamptz) to service_role;
