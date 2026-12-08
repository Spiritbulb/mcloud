# Storefront section templates: design

Date: 2026-12-08. Status: ready for approval.

## Why

Stores look too alike. Every home page is built from the same six sections (Hero, Collections, Featured products,
All products, Gallery, Services), and five of those only show store data. A merchant has nowhere to tell their story,
answer the questions customers keep asking on WhatsApp, show reviews, or add video. The owner wants "content sections,
media, the works", with the better ones used as reasons to upgrade to Hobby or Pro.

The approach comes from a survey of Shopify (Dawn, Horizon, premium themes), Squarespace 7.1, Wix, Framer and Square
Online, plus research on what builds trust with Kenyan buyers (cash on delivery, WhatsApp ordering, chat screenshots as
reviews). Squarespace's model fits best: a few list sections, each drawn in several layouts from one item shape, so
variety grows with layouts rather than with new section code.

## Goals

- Six new hero layouts, so the first screen of a store can look clearly different from its neighbours.
- Eleven new section types, each with one to three layouts.
- One shared item shape and one Editor control for every section that repeats things.
- Each new template is written once and works in all four themes (classic, classic-2, soft, studio) and every colour
  scheme.
- Paid layouts and sections can be tried in the Editor by any plan, and are published only on the right plan.
- Nothing changes for existing stores on the day this ships.

## Non-goals

- New layouts for the five existing data sections (product carousel and so on). A later round.
- Free-form nested blocks (Shopify Horizon style). Ruled out: mostly Editor work, and the Editor is being redesigned
  for Reach.
- A trust bar section. Dropped by the owner; the scrolling-strip hero covers short trust messages.
- Redesigning the Editor. New controls follow the current Editor's patterns.

## Anti-goals

- A section that breaks or vanishes when a store changes plan, theme or colour scheme.
- Paying for hosting large video files on the Free plan.
- Any merchant-entered link that can run script on a shopper's browser.

## Approaches considered

1. **One section per idea** (Shopify Dawn): each new look is a new template with fixed fields. Simple, but variety
   costs a template each and stores still converge.
2. **A few list sections, each drawn many ways** (Squarespace): one item shape, a Layout setting per section, heroes
   as more Hero layouts. **Chosen by the owner**: most variety for the least code, and plans can gate single layouts.
3. **Free-form blocks** (Shopify Horizon): most freedom, but mostly Editor work on an Editor about to be redesigned.

## What gets built

Badges below are the plan each needs. "Free" means every plan.

### Hero layouts

The Hero section's Layout select grows from three options to eight.

| Layout | Plan | Notes |
|---|---|---|
| Full-bleed photo | Free | Exists (`full`). |
| Split | Free | Exists (`split`). |
| Text only | Free | Exists (`minimal`). |
| Product spotlight | Free | One picked product: photo, name, price, compare-at price, Add to cart, and a WhatsApp button when the store has a WhatsApp number. |
| Editorial big type | Hobby | Very large headline on the section's scheme background, an optional small photo. |
| Collage | Hobby | Headline tile plus three or four photo tiles in an uneven grid. Photos come from the hero's slides' images. |
| Slideshow | Free | Exists in effect: a hero with two or more slides already rotates. Becomes a named layout; stays free (owner, 2026-12-08). |
| Text with scrolling strip | Hobby | Text-only hero with a moving band of short messages under it (a list of short texts). |
| Video background | Pro | A muted, looping uploaded clip behind the text, with a poster image. |

### New sections

| Section | Plan | Layouts | Content |
|---|---|---|---|
| Our story (image with text) | Free | Image beside text; text card over image; text only | Heading, text, image, optional button. |
| Columns | Free | Icons; image cards; numbered steps | Items: icon or image, title, text, optional button. 2 to 4 per row. |
| FAQ | Free | Accordion; heading beside; all open in 2 columns | Items: question, answer. |
| Testimonials | Free | Cards; one big quote (rotates); chat screenshots | Items: quote, name, place, stars (optional), or a screenshot image for the chat layout. |
| Order on WhatsApp / contact | Free | Centred; side by side; with photo and hours | Heading, text, button (WhatsApp, call or link), hours, location line, image. |
| Location / map | Free | Map beside text | Address, hours, button; an embedded Google map of the address. |
| Sign-up | Free | Email; WhatsApp list | Heading, text, which contact it asks for. Stores what visitors submit (see below). |
| Logos | Hobby | Row; scrolling; grid | Items: logo image, optional link. |
| Video | Hobby | Full width; beside text; reels row | YouTube or TikTok links (no uploads). Reels row: up to 4 vertical clips. |
| Promo / countdown | Hobby | Countdown; offer with photo; code banner | Heading, text, button, optional end time, optional code. Hides itself once the end time passes. |
| Shop the look | Pro | Dots on photo; photo with product list | One photo; items: a picked product plus a position (x, y in %) on the photo. |

### Items

Sections that repeat things store them in the section's own settings, `section.settings.items` (an array), so two FAQ
sections on one page have separate questions. This is different from the hero slides and gallery photos, which live in
`stores.settings` (`heroSlides`, `galleryPhotos`) and stay where they are.

One item shape covers every list; each section uses the fields it needs: `title`, `text`, `image`, `icon`,
`buttonText`, `buttonUrl`, `product` (a product id), `x`, `y`, `stars`, `place`. The section schema declares the list
and which fields its Editor form shows, so the Editor's item control is generic. The existing list UI (the
`heroSlides`/`galleryPhotos` panel in `section-content.tsx`, with add, move, duplicate and delete from `item-ops.ts`)
is the pattern to reuse.

Caps: at most 12 items per list (logos 24, strip messages 8). Icons come from a fixed set the platform ships, not
uploads.

### Plans

- Each paid layout and paid section names the plan it needs, in the section registry next to its schema.
- **In the Editor**, every plan sees every layout and section, paid ones marked Hobby or Pro. A merchant can pick one
  and see it in the preview, which always draws paid things in full (with a note of the plan they need and what
  visitors see instead). (Owner's choice: try before you buy.)
- **Saving** is refused only when the page *adds or changes* something above the store's plan compared with the saved
  page: a new paid section, or a section switched to a paid layout. Paid things already saved (a store that dropped a
  plan) can stay, be moved, or be deleted, and the rest of the page stays editable. The check runs before any of
  Save's writes (theme, colours, sections, settings), so a refused Save writes nothing; the message names the plan and
  links to Billing. *(Builder-check call.)*
- **On the live store**, the renderer checks the store's plan with `getStorePlan()` and draws anything above it in a
  free form: a paid hero layout becomes Full-bleed (Collage, Video) or Text only (Editorial, Strip); a paid section
  renders nothing for visitors. This is what a store that drops a plan sees; it never breaks.
- Free sections are never gated.

### Sign-up storage

A new table holds submissions per store (store id, kind: email or WhatsApp, the value, created time), filled by a new
public route with rate limiting and basic validation, scoped by store. Merchants see and export (CSV) their list on a
simple settings page. When Reach's dashboard is built it takes the page over. The table stands alone, keyed by store;
it does not feed the WhatsApp bot or other tables. Migration file first, as the repo requires.

Consent (owner, 2026-12-08), for Kenya's Data Protection Act: the form always shows a fixed line, "By signing up you
agree to hear from <store name>. You can ask to be removed any time." No confirmation email or code. The merchant can
delete anyone from the list; rows are kept until deleted. The list page is available on every plan.

### Safety

- Every link a merchant writes (`buttonUrl`, logo links, the existing gallery `ctaUrl`) passes through one URL check
  that allows `https:`, `http:`, `tel:`, `mailto:`, `wa.me` links and paths on the store, and drops anything else. In
  the Liquid templates this is a filter, so it cannot be forgotten section by section.
- Video sections take a link; the template builds the embed URL from the parsed video id, never from the link itself.
- The map embeds a keyless Google Maps search of the address text, escaped, with an "Open in Google Maps" link under
  it that works even if the embed ever stops. No API key, env var or billing. *(Builder-check call.)*
- The countdown and the rotating testimonial need a little browser script; public store pages are cached for an hour,
  so the countdown's "hide when ended" happens in the browser.
- Uploaded video (Pro hero, owner 2026-12-08): mp4 or webm, up to 15 MB, through `/api/upload` with the usual
  store-scoped key. **Only Pro stores may upload a video** (the upload route checks the plan for video). On other plans
  the Editor previews the layout with a sample clip the platform ships. `/api/media` learns to serve video with Range
  requests (streamed from the private bucket, like images). A poster image is required. Visitors who prefer reduced
  motion, and narrow screens, see the poster instead.

### Templates

New sections are written once under `classic/sections/`, using only the shared colour tokens (`--sf-*`), and the
other themes fall back to them through `templateKeyFor`. A theme may add its own version later. The new hero layouts
are partials included from each theme's `hero.liquid`, written once and shared. Run `npm run gen:manifest -w
@mcloud/liquid` after template changes.

Every new section renders nothing when it has no content, and shows the Editor placeholder (added 2026-12-08) in the
preview.

## Build order

Each step is its own release.

1. Foundations: per-section item lists in the schema and Editor, the URL filter, plan requirements in the registry,
   Save refusal, and the live-store fallback.
2. Free sections: Our story, Columns, FAQ, Testimonials, WhatsApp / contact, Location.
3. Hero layouts.
4. Paid sections: Logos, Video, Promo / countdown, Shop the look.
5. Sign-up (new table, public route, merchant list page).

## Left to the builder

- Exact field names inside the item shape, as long as it is one shape shared by all lists.
- The icon set (a small set covering delivery, payment, quality, support, location, time).
- How the Editor places a Shop the look dot (click on the image is expected).
- Section defaults and seed content for each new section, written so a freshly added section looks finished.
- Visual details of each layout, within the colour-scheme and token rules.
