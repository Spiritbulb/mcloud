-- Shopper accounts: one customers row per shopper per store, whatever case the email was typed in.
--
-- Shoppers now sign in with WorkOS, whose identity is the verified email lowercased. getStoreCustomer
-- looks a shopper up case-insensitively and inserts the lowercased address. The old unique key on
-- (store_id, email) is case-sensitive, so "Jane@x.co" and "jane@x.co" could both exist for one
-- store. This lowercases what is there and replaces the key with one on (store_id, lower(email)).
--
-- If two rows in one store differ only in case, the update fails: lowercasing one collides with the
-- other under the old (store_id, email) key ("duplicate key value violates unique constraint
-- customers_store_id_email_key"), and the transaction rolls back. List them with:
--   select store_id, lower(email), array_agg(id) from public.customers
--   group by 1, 2 having count(*) > 1;
-- and merge or delete the duplicate before running this again.
begin;

update public.customers set email = lower(email) where email <> lower(email);

alter table public.customers drop constraint if exists customers_store_id_email_key;
drop index if exists public.customers_store_id_email_key;

create unique index if not exists customers_store_id_lower_email_key
  on public.customers (store_id, lower(email));

commit;
