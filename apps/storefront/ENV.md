# Storefront environment

Names only, never values. Everything below is read at runtime from `.env.local` (dev) or Vercel project settings.

```sh
# Environment the storefront needs once it serves the merchant area (/org/*).
# Names only: copy to .env.local and fill in values. Never commit real values.

# --- Already required by the storefront ---
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_WEB_ORIGIN=              # https://mcloud.co.ke : where login, the org hub and billing live (webAppOrigin())
NEXT_PUBLIC_AUTH_ORIGIN=             # optional; where sign-in screens live. Defaults to NEXT_PUBLIC_WEB_ORIGIN. See docs/storefront-domain-move.md
# NEXT_PUBLIC_API_BASE_URL is no longer read. Store calls are same-origin (/api) and payment calls go to
# NEXT_PUBLIC_WEB_ORIGIN (lib/api-base.ts). It can be deleted from the Vercel project.
# NEXT_PUBLIC_ADMIN_ORIGIN is no longer read here: the Editor lives on the storefront and frames its own
# preview (CSP frame-ancestors 'self'). It can be deleted from the storefront's Vercel project (web still uses it).
PREVIEW_SECRET=                      # must match apps/web
REVALIDATE_SECRET=                   # must match apps/web; authorises POST /api/revalidate (public-page cache purge)

# --- Added for /org/* auth (WorkOS AuthKit) ---
WORKOS_API_KEY=
WORKOS_CLIENT_ID=
WORKOS_COOKIE_PASSWORD=              # MUST be identical to apps/web so each app can read the other's session
WORKOS_COOKIE_DOMAIN=.mcloud.co.ke   # share the session cookie across web + app.mcloud.co.ke
WORKOS_COOKIE_NAME=                  # optional, default wos-session. Staging sets its own (same on staging web) so it never overwrites the live session
NEXT_PUBLIC_WORKOS_REDIRECT_URI=     # only if the storefront ever hosts the auth callback (currently web does)

# --- Added for settings features ---
RESEND_API_KEY=                      # team invites / notification emails
VERCEL_TOKEN=                        # custom-domain management (api/store/domain)
VERCEL_PROJECT_ID=                   # the STOREFRONT project: domains attach to the app serving them
VERCEL_TEAM_ID=
NEXT_PUBLIC_SITE_ORIGIN=             # storefrontUrl() display origin, e.g. https://app.mcloud.co.ke
NEXT_PUBLIC_STOREFRONT_ORIGIN=       # used by web redirects; listed here for parity
NEXT_PUBLIC_DEPLOY_ENV=              # "staging" on staging only (inlined at build): noindex, robots.txt, Staging bar, no custom-domain redirects. Unset in production

# --- PalPluss store checkout ---
PALPLUSS_STORE_PAYMENTS=             # "1" = Pro stores' shoppers get a PalPluss STK push (web does the push). Must match apps/web

# --- Uploads (Backblaze B2, @mcloud/merchant/b2; web needs the same values). No CORS needed (server-side PUT). Private bucket: served via /api/media ---
B2_ENDPOINT=                         # https://s3.<region>.backblazeb2.com
B2_REGION=
B2_BUCKET=
B2_KEY_ID=
B2_APPLICATION_KEY=
B2_PUBLIC_URL=                       # leave unset while the bucket is private; set once it is public
# R2_WORKER_URL / R2_AUTH_SECRET are no longer read and can be deleted.

# --- Shopper sign-in (separate WorkOS environment; read at request time only, never the merchant WORKOS_* vars) ---
SHOPPER_WORKOS_API_KEY=
SHOPPER_WORKOS_CLIENT_ID=
SHOPPER_WORKOS_COOKIE_PASSWORD=      # 32+ chars; seals the mc-shopper cookie and signs the Google sign-in state

# --- Possibly needed (confirm during Phase 3) ---
# HANDOFF_ENC_KEY (only if settings code paths touch the SSO handoff). No AUTH0_* vars (Auth0 is gone).
```
