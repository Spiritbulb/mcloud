# Section templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Six new hero layouts, eleven new section types, one shared item list, plan-gated paid layouts and sections, and a sign-up list, all working in the four themes and every colour scheme.

**Architecture:** Sections stay registry entries in `apps/storefront/lib/sections.ts` with Liquid files under `packages/liquid/themes/classic/sections/` (other themes fall back through `templateKeyFor`). Repeated content lives in the section's own settings as an `items` setting field, edited by one generic Editor control. Plan rules are pure functions in `apps/storefront/lib/section-plans.ts`, applied by `renderPage` (live fallback), by `updatePageSections` (authoritative refusal) and by the Editor before any write.

**Tech Stack:** Next 16 App Router, React 19, liquidjs, Supabase (service role, server only), `node:test` + `assert`.

**Spec:** `docs/superpowers/specs/2026-12-08-section-templates-design.md`

## Global Constraints

- Nothing changes for existing stores: every existing default and template output stays byte-for-byte where its settings are unchanged.
- New sections use only `--sf-*` tokens and `sf-*` classes; no fixed colours (`no-fixed-colours.test.ts`).
- Every merchant-written link goes through the `safe_url` Liquid filter: allows `https:`, `http:`, `tel:`, `mailto:`, `wa.me/…` (normalised to `https://wa.me/…`) and same-store paths (`/…` not `//…`, `#…`); anything else becomes `''`.
- Item caps: 12 per list; logos 24; hero strip messages 8.
- Paid: Hobby = Editorial, Collage, Strip hero layouts; Logos, Video, Promo sections. Pro = Video hero layout; Shop the look section. Everything else Free (Slideshow too).
- Live fallback: Collage, Video → `full`; Editorial, Strip → `minimal`; paid section → nothing.
- Save refuses only new over-plan things versus the saved page; the check runs before any write.
- Video upload: `video/mp4` or `video/webm`, ≤ 15 MB, Pro only; poster image required; reduced-motion and narrow screens see the poster.
- Sign-up consent line, exact: "By signing up you agree to hear from <store name>. You can ask to be removed any time."
- Copy has no em dashes. After template edits run `npm run gen:manifest -w @mcloud/liquid`.
- Schema changes start as a file in `migrations/`.

## Review Focus

1. A store that drops from Pro to Free with a Video hero and a Shop the look section: the hero shows Full-bleed, Shop the look renders nothing, and the merchant can still save other edits (test in Task 2).
2. Duplicating a paid section on a plan below it is refused even though one is already saved (test in Task 2).
3. A merchant link like `javascript:alert(1)`, ` JaVaScRiPt:`, `//evil.com` or `data:` renders as no link (test in Task 1).
4. A YouTube or TikTok link with extra query noise, or a non-video link, embeds only from the parsed id, or not at all (test in Task 6).
5. A countdown whose end time already passed when the cached page was built hides in the browser, and a sign-up posted twice for the same value does not error or duplicate (tests in Tasks 6 and 7).

---

### Task 1: Item lists, URL filter, plan marks in the registry

**Files:**
- Modify: `packages/verticals/src/schema.ts`, `packages/verticals/src/index.ts`
- Create: `packages/liquid/src/safe-url.ts`, `packages/liquid/src/safe-url.test.ts`
- Modify: `packages/liquid/src/engine.ts`, gallery templates in all four themes (`ctaUrl | safe_url`)
- Modify: `apps/storefront/app/(merchant)/…/settings/editor/settings-fields.tsx`, `editor-state.ts`, `editor-client.tsx`
- Create: `…/editor/items-field.tsx`

**Interfaces:**
- Produces: `SettingField` gains `{ id; type: 'items'; label; noun: string; max: number; fields: ItemField[]; default?: SectionItem[] }`; select options gain `plan?: 'hobby' | 'pro'` and `fallback?: string`; every field gains optional `showIf?: { field: string; in: string[] }`.
- `ItemField = { key: keyof SectionItem; label: string; kind: 'text' | 'textarea' | 'image' | 'icon' | 'url' | 'product' | 'stars' | 'point' }`.
- `SectionItem = { title?, text?, image?, icon?, buttonText?, buttonUrl?, product?, x?, y?, stars?, place? }`.
- `safeUrl(raw: unknown): string` in `@mcloud/liquid`; filter name `safe_url`.
- `EditorAction` `section-field` gains optional `key?: string | null` (undo coalescing override).

- [ ] Test `safe-url.test.ts`: `https://a.co` kept; `wa.me/254700` → `https://wa.me/254700`; `tel:+254700` and `mailto:a@b.co` kept; `/store/x/y` and `#faq` kept; `javascript:alert(1)`, `  JaVaScRiPt:x`, `java\tscript:x`, `//evil.com`, `data:text/html,x`, `vbscript:x`, non-string → `''`.
- [ ] Implement, register filter, pipe gallery `ctaUrl` through it.
- [ ] `ItemsField` reuses `applyItemOp` with a seed of `{}`; disables Add at `max`; structural ops dispatch with `key: null`, text edits with `items:<i>:<key>`. `showIf` hides fields in `SettingsFields`. Select options with a plan above the store's show " · Hobby" / " · Pro".
- [ ] editor-state test: two `section-field` edits with the same explicit key are one undo step; `key: null` is always its own step.
- [ ] Commit `feat(storefront): sections can hold their own item lists, and merchant links are checked`.

### Task 2: Plan rules, live fallback, Save refusal

**Files:**
- Create: `apps/storefront/lib/section-plans.ts`, `section-plans.test.ts`
- Modify: `lib/sections.ts` (`SectionDef.plan?`), `lib/render-page.ts` (`ctx.plan`), the three `renderPage` callers, `settings/actions.ts`, `editor/page.tsx`, `editor/editor-client.tsx`, `editor/add-section-dialog.tsx`

**Interfaces:**
- `type Tier = 'free' | 'hobby' | 'pro'`
- `paidFeatures(section, registry): { key: string; plan: 'hobby'|'pro'; label: string }[]` — `type:<t>` for a paid section; `<t>.<field>:<value>` for each chosen paid option.
- `newOverPlan(next, stored, plan, registry): { plan; label } | null` — multiset of over-plan feature keys in `next` minus `stored`; first surplus wins.
- `forVisitors(section, plan, registry): PageSection | null` — null for an over-plan section; over-plan option values replaced by `fallback ?? field.default`.
- `planNote(section, plan, registry): string | null` — Editor-only text, e.g. "Pro plan. Visitors see Full-bleed photo until you upgrade."
- `PageRenderContext.plan?: Tier` (missing = `'free'`). Server action `checkSectionsPlan(slug, sections): Promise<{ error: string | null; billing?: string }>`.

- [ ] Tests: Free store, saved page has `video` hero + `shop-look`, next page reorders them and edits text → null. Next duplicates `shop-look` → refusal naming Pro. Hobby store adding `logos` → null. `forVisitors` maps `video` → `full`, `editorial` → `minimal`, drops `shop-look` on Free, keeps all on Pro.
- [ ] renderPage: visitors get `forVisitors`; with `placeholders` (Editor) the section renders in full plus an `sf-plan-note` bar with `planNote`.
- [ ] `updatePageSections` refuses with `newOverPlan`; editor `save()` calls `checkSectionsPlan` first when sections changed, and on refusal writes nothing and shows the message with a Billing link (`reachLinks(orgSlug).billing`).
- [ ] Add dialog marks paid choices above the store's plan with a Hobby/Pro badge.
- [ ] Commit `feat(storefront): paid sections and layouts can be tried in the Editor and fall back for visitors`.

### Task 3: Free sections

**Files:** `classic/sections/{story,columns,faq,testimonials,contact,location}.liquid`, `classic/snippets/icon.liquid`, `lib/sections.ts`, `render-page.ts` (`EMPTY_HINTS`), `add-section-dialog.tsx` (icons), `editor-client.tsx` (`ADDABLE`), `packages/liquid/src/new-sections.test.ts`

Layouts (`layout` select): story `beside | card | text`; columns `icons | cards | steps` + `per_row` 2–4; faq `accordion | beside | open`; testimonials `cards | quote | chats`; contact `centred | beside | photo` + `action: whatsapp | call | link`; location `map`. Icons: `delivery, payment, quality, support, location, time, star, heart`.

- [ ] Test per section per theme: renders nothing with no content; renders seed content; links go through `safe_url` (a `javascript:` button URL renders no `href="javascript`); the map iframe `src` is `https://www.google.com/maps?q=<url-encoded address>&output=embed` and an "Open in Google Maps" link follows it.
- [ ] Contact's WhatsApp button uses `store.settings.socialLinks.whatsapp` digits when the section has none.
- [ ] Seed defaults so an added section looks finished. Commit `feat(storefront): story, columns, FAQ, testimonials, contact and location sections`.

### Task 4: Hero layouts

**Files:** `classic/snippets/hero-layouts.liquid`, all four `hero.liquid`, `lib/sections.ts` (hero schema + `pickContext` adds `spotlight`, `whatsapp`), `components/store/liquid-cart-bridge.tsx`, store layout, `public/sample/hero-sample.mp4`

- Layout options: `full`, `split`, `minimal`, `spotlight`, `editorial` (hobby, fallback `minimal`), `collage` (hobby, `full`), `slideshow` (renders as full), `strip` (hobby, `minimal`), `video` (pro, `full`).
- New hero fields with `showIf`: `spotlight` (products, max 1), `strip` (items, max 8, `title`), `video` (text, read-only upload control), `poster` (image).
- [ ] Tests per theme: each new layout renders its marker class `sf-hero--<layout>`; spotlight with no product renders the normal full hero; `video` without a poster renders the full layout; the video tag has `muted loop playsinline` and no `src` until script decides (`data-src`).
- [ ] Spotlight Add to cart button carries `data-sf-add-to-cart` + product data; `LiquidCartBridge` (inside `CartProvider`) handles clicks.
- [ ] Commit `feat(storefront): six new hero layouts`.

### Task 5: Video upload and streaming

**Files:** `packages/merchant/src/upload-key.ts` (+test), `packages/merchant/src/b2.ts` (`getObject(key, range?)`), `api/upload/route.ts`, `api/media/[...key]/route.ts`, `editor/video-field.tsx`

- `checkUploadHeaders(contentType, contentLength, opts?: { allowVideo?: boolean })`: video types `video/mp4`, `video/webm`, max `MAX_VIDEO_BYTES = 15 * 1024 * 1024`; without `allowVideo` a video type is 403 "Video uploads need the Pro plan".
- `isServableMediaType` accepts raster images and the two video types. Media route parses `Range: bytes=a-b`, answers 206 with `Content-Range`, `Accept-Ranges: bytes`.
- [ ] Tests for header checks and the range parser `parseRange(header, size): { start; end } | null | 'invalid'`.
- [ ] Commit `feat(storefront): Pro stores can upload a hero video`.

### Task 6: Paid sections

**Files:** `classic/sections/{logos,video,promo,shop-look}.liquid`, `lib/video-embed.ts` (+test), `lib/sections.ts`, `editor/items-field.tsx` (`point` kind)

- `videoEmbed(url): { provider: 'youtube' | 'tiktok'; id: string; src: string } | null`: YouTube `watch?v=`, `youtu.be/`, `shorts/`, `embed/` → `https://www.youtube-nocookie.com/embed/<id>`; TikTok `/video/<digits>` → `https://www.tiktok.com/embed/v2/<id>`. ids validated by `^[A-Za-z0-9_-]{11}$` and `^\d{6,25}$`. `pickContext` hands the template parsed embeds only.
- Promo: `ends_at` (text, ISO local); template writes `data-sf-ends`; inline script hides the section after that time and ticks the counter.
- [ ] Tests: `videoEmbed` cases incl. `https://evil.com/watch?v=dQw4w9WgXcQ` → null; promo with past `ends_at` still renders markup with `data-sf-ends`; shop-look dots carry `left:x%; top:y%` clamped to 0–100.
- [ ] Commit `feat(storefront): logos, video, promo and shop the look sections`.

### Task 7: Sign-up

**Files:** `migrations/20261209_store_signups.sql`, `classic/sections/signup.liquid`, `app/api/store/[slug]/signup/route.ts`, `lib/signup-logic.ts` (+test), `lib/admin/signups.ts`, `settings/signups/page.tsx` + `client.tsx`, `packages/verticals/src/nav.ts`

- Table `store_signups(id uuid pk, store_id uuid fk stores on delete cascade, kind text check in ('email','whatsapp'), value text, created_at timestamptz default now(), unique(store_id, kind, value))`, RLS on, no policies.
- `normaliseSignup(kind, raw): string | null` — email lowercased, ≤ 254, simple shape; WhatsApp Kenyan numbers to `2547…`/`2541…` digits, else 9–15 digits.
- Route `// @route-kind: public — shoppers sign up without an account`; rate limit 5 / 10 min per store+IP; upsert ignore duplicates; 200 `{ ok: true }`.
- Settings page lists, deletes, exports CSV (server action returns CSV text); nav tab `signups` "Sign-ups" under Selling.
- [ ] Tests: normaliser cases; CSV escapes quotes and leading `=+-@`.
- [ ] Commit `feat(storefront): sign-up section and the merchant's sign-up list`.

### Task 8: Verify, document, push staging

- [ ] `npx turbo run typecheck lint test --concurrency=1`; `NODE_ENV=production npx turbo run build --concurrency=1`.
- [ ] Apply the migration with `npm run db:migrate`.
- [ ] Merge into `staging`, push.
