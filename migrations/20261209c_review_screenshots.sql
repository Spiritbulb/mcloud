-- Reviews the merchant adds themselves (a customer's WhatsApp message, say), with an optional
-- screenshot, so the Testimonials section can show real reviews instead of its own copy.
--
-- author_name / author_place: who said it, for reviews with no customer account behind them.
-- image_url: a screenshot of the message (an uploaded /api/media/… URL or an https link).
-- product_id becomes optional: a message about the shop as a whole belongs to no product.
-- Shopper reviews still always carry a customer and a product (api/store/[slug]/reviews).

alter table public.product_reviews
  add column if not exists author_name text,
  add column if not exists author_place text,
  add column if not exists image_url text;

alter table public.product_reviews
  alter column product_id drop not null;

alter table public.product_reviews
  drop constraint if exists product_reviews_has_author,
  add constraint product_reviews_has_author
    check (customer_id is not null or nullif(btrim(author_name), '') is not null) not valid;
-- not valid: older reviews whose customer was since removed have neither, and stay as they are.

alter table public.product_reviews
  drop constraint if exists product_reviews_lengths,
  add constraint product_reviews_lengths
    check (coalesce(length(author_name), 0) <= 80
       and coalesce(length(author_place), 0) <= 80
       and coalesce(length(image_url), 0) <= 2048);

-- The Testimonials section reads a store's newest published reviews.
create index if not exists product_reviews_store_published_idx
  on public.product_reviews (store_id, created_at desc)
  where is_published;
