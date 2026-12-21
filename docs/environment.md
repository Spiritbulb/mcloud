# Environment variables

Names and purposes only. Never commit values. Locally they live in `apps/<app>/.env.local`
(gitignored; `vercel env pull` fetches them). In production they are Vercel project
settings. The list is generated from `process.env.*` usage, so if you add a variable,
add it here.

`NEXT_PUBLIC_*` values are **inlined at build time**: changing one needs a redeploy.
`turbo.json` runs in strict env mode: a non-`NEXT_PUBLIC_` variable that code reads **during
`next build`** must be listed in `tasks.build.env`, or it is invisible to the build.

## Shared by both apps

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key (server only; bypasses RLS) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY` | Public anon key for browser clients. Two names are in use (`packages/db`); set both. |
| `WORKOS_API_KEY`, `WORKOS_CLIENT_ID` | WorkOS AuthKit |
| `WORKOS_COOKIE_PASSWORD` | Seals the session cookie. **Must be identical in web and storefront.** |
| `WORKOS_COOKIE_DOMAIN` | `.mcloud.co.ke`, so the session is shared across subdomains |
| `WORKOS_COOKIE_NAME` | Optional, default `wos-session`. Staging web and the staging storefront set the same other name (e.g. `wos-session-staging`): both share `.mcloud.co.ke` with production, so the default would make a staging sign-in replace the live one |
| `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | WorkOS AuthKit redirect target, `<origin>/callback` for each app's own origin |
| `SHOPPER_WORKOS_API_KEY`, `SHOPPER_WORKOS_CLIENT_ID` | Storefront only: the separate WorkOS environment for shoppers (Reach accounts), never the merchant one |
| `SHOPPER_WORKOS_COOKIE_PASSWORD` | Storefront only, 32+ chars: seals the host-only `mc-shopper` cookie and signs the Google sign-in state. Not the same value as `WORKOS_COOKIE_PASSWORD` |
| `NEXT_PUBLIC_SITE_ORIGIN` | Display/canonical origin for stores, e.g. `https://app.mcloud.co.ke` |
| `PREVIEW_SECRET` | Signs Editor preview tokens. **Must match in both apps.** |
| `REVALIDATE_SECRET` | Authorises web's calls to the storefront's `/api/revalidate` (cache purge). **Must match in both apps.** Without it web's edits show on public pages only at the next hourly refresh. |
| `RESEND_API_KEY` | Transactional email via `@mcloud/mail` (invites, paid orders, wallet and plan receipts, waitlist). Unset: sends are skipped with a warning |
| `DARAJA_ENV` | `production` for live M-PESA, otherwise sandbox. Not a credential: it picks the Safaricom environment for **merchants'** own Daraja keys. The platform has no Daraja keys. |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MODE` | PayPal (`live` or sandbox) |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_STORE_NAME` | Used to build payment return URLs and client calls to the provider endpoints |
| `NEXT_PUBLIC_STOREFRONT_ORIGIN` | Where web redirects store traffic |
| `NEXT_PUBLIC_DEPLOY_ENV` | `staging` on the staging deployment (`staging.mcloud.co.ke`): robots and sitemap shut crawlers out, every response says `noindex`, a "Staging" bar shows on every page, and the Daraja callback goes to the app's own origin. Unset in production. Inlined at build. A staging build also needs `NEXT_PUBLIC_ADMIN_ORIGIN=https://staging.mcloud.co.ke` and a sandbox `DARAJA_ENV`. The storefront reads it too (staging host `staging-app.mcloud.co.ke`): `robots.txt` disallows everything (in production it stays a 404), every response says `noindex`, the bar shows, and stores are never sent to or linked on their custom domain, which is the live site. |
| `B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY` | The Backblaze B2 bucket for merchant uploads (`@mcloud/merchant/b2`). Set on **both** web and storefront (web stores mobile uploads); same names as Nuru's, different bucket and key |
| `B2_PUBLIC_URL` (optional) | Set only once the bucket is **public**: the base URL new uploads link to (e.g. `<B2_ENDPOINT>/<B2_BUCKET>` or a CDN). Unset: uploads are served through the storefront's `/api/media` proxy |

## `apps/web` only

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string, used only by `npm run db:migrate` / `db:status` (`scripts/migrate.mjs`); read from the environment or the repo-root `.env`. Not needed to run the apps |
| `NEXT_PUBLIC_GA_ID` | Optional. Overrides the built-in production GA4 property (e.g. a staging property). Inlined at build, so changing it needs a redeploy. |
| `HANDOFF_ENC_KEY` | Encrypts mobile → web SSO handoff tickets |
| `NEXT_PUBLIC_ADMIN_ORIGIN` | Web's own public origin (`https://www.mcloud.co.ke`): SSO handoff redirects and payment return URLs (wallet top-up, Reach orders). The storefront no longer reads it. |
| `PARTNER_AUTH_SECRET` | `x-partner-secret` for `/api/partner/*` |
| `CRON_SECRET` | Authenticates Vercel cron calls |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_PASSWORD` | Store-review test login for the mobile app |
| `GOOGLE_SA_EMAIL`, `GOOGLE_SA_PRIVATE_KEY`, `GOOGLE_ADMIN_SUBJECT` | Google service account (adds testers to the beta Google Group) |
| `BETA_GROUP_EMAIL`, `BETA_PLAY_OPT_IN_URL` | Closed-testing group and opt-in link |
| `PALPLUSS_API_KEY`, `PALPLUSS_BASE_URL` | PalPluss (wallet top-ups, Reach payments) |
| `PALPLUSS_STORE_PAYMENTS` | `1` turns on PalPluss STK push for Pro stores' shoppers (see [payments.md](payments.md)). Unset = off, every store behaves as before. **Also set it on the storefront project** (its integrations endpoint decides what checkout shows). Runtime only |
| `PALPLUSS_STORE_API_KEY` | Optional separate PalPluss key for store checkout, so a store problem cannot affect wallet top-ups. Falls back to `PALPLUSS_API_KEY`. Runtime only |
| `UPCLOUD_API_TOKEN` | UpCloud (servers) |
| `SERVER_AGENT_SIGNING_KEY` | The platform's Ed25519 private key (PKCS#8 DER, base64) that signs every request to a server's agent. Secret; anyone holding it can drive every agent. Generation steps in [server-agent.md](server-agent.md). Runtime only |
| `SERVER_AGENT_MODE` | `mock` serves the server panel from an in-memory fake agent with sample data (local development and staging). Anything else, or unset, is live. **Never `mock` in production.** Runtime only |
| `SERVER_AGENT_INSTALL` | `1` installs the panel agent on new Debian and Ubuntu servers through cloud-init. Also needs `SERVER_AGENT_SIGNING_KEY`, `SERVER_AGENT_PLATFORM_URL` and a pinned `AGENT_RELEASE.sha256`; otherwise nothing is installed. Runtime only |
| `SERVERS_CRON_SECRET` | Bearer secret for the web cron routes `POST /api/cron/servers/reconcile` (every 5 minutes) and `/api/cron/servers/bill` (every 10), called by the cron Worker (`tools/cron-worker`), whose environment holds the same value as a Worker secret. Each deployment has its own. Unset means the routes refuse every call. Runtime only |
| `SERVER_AGENT_PREPARED_TEMPLATES` | Comma-separated template uuids whose image already has Docker and the panel agent (`docs/server-agent.md`, "Prepared image"). Servers from them skip the apt install and the download. On staging: the reverb stand-in's `e1d5b0a4-7c62-4f39-8a1e-5b9c3d7f2a04`. Runtime only |
| `SERVER_AGENT_PLATFORM_URL` | The public `https` origin that new servers' agents call to enrol (`/api/agent/enrol`), e.g. the production or staging web URL. Runtime only |
| `SERVER_AGENT_RELAY_URL` | The `https` URL of the agent relay Worker. Handed to agents in the enrol and heartbeat answers so they dial out to it. Unset, not `https`, or with a path, query or hash: no relay URL is given. Runtime only |
| `SERVER_AGENT_RELAY_SECRET` | Shared secret the platform sends to the relay as `x-relay-secret` with every agent request, and the relay sends back to `/api/agent/relay/cert`. Secret. Unset: the cert route refuses every call and the panel cannot reach agents. The Worker holds the same value as its `RELAY_SECRET` secret (and `PLATFORM_ORIGIN` as a var), set in `tools/agent-relay`, not here. Runtime only |
| `SERVER_AGENT_EXTRA_PUBLIC_KEYS` | Optional. Extra Ed25519 public keys (PEM, separated by blank lines) handed to agents at enrolment next to the one derived from the signing key, so the key can be rotated. Runtime only |
| `UPCLOUD_API_BASE` | Points the UpCloud client at the reverb test stand-in (`tools/reverb-upcloud`), e.g. `http://reverb:8731/1.3`; `UPCLOUD_API_TOKEN` is then the stand-in's token. Allowed only under `next dev` or on staging; set anywhere else, every UpCloud call fails. Reverb servers are never billed. Unset in production. |
| `REVERB_UPCLOUD_ORGS` | Comma-separated org slugs allowed to create reverb test servers (default `spiritb`). Only read when `UPCLOUD_API_BASE` is set. |
| `REVERB_UPCLOUD_SSH_JUMP` | SSH jump host shown in the reverb-mode connect command (`ssh -J <this> …`), default `bentley@reverb`. Reverb VMs have private addresses. |
| `MCLOUD_CLOUD_SERVERS` | `on` lets org owners and admins create new UpCloud servers. Unset (the default for now) hides Create server, redirects `/servers/new` and makes the create API answer `403`; existing cloud servers still list and can be deleted. Own servers are unaffected. Runtime only. |
| `NEXT_PUBLIC_LIVE_ORIGIN`, `NEXT_PUBLIC_STAGING_ORIGIN` | Optional overrides for the platform-admin "Open on live site" / "Open on staging" links (defaults `https://mcloud.co.ke`, `https://staging.mcloud.co.ke`). The link shows on staging and on the Vercel production deployment only. Inlined at build. |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Cloud API sending (system-user token and the sending number's id). See [whatsapp.md](whatsapp.md). Runtime only |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Verify inbound webhooks (`X-Hub-Signature-256`) and Meta's registration handshake. All four WhatsApp secrets must be set or the integration stays off |
| `WHATSAPP_BUSINESS_NUMBER` | Optional display number (`+254...`) shown in link instructions and used for the `wa.me` button |
| `ANTHROPIC_API_KEY` | Legacy `/api/mobile/chat` (Anthropic path) |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_CHAT_DEPLOYMENT`, `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` | Legacy `/api/mobile/chat` and embeddings (Azure path) |
| `AZURE_VISION_ENDPOINT`, `AZURE_VISION_API_KEY` | OCR for legacy `/api/mobile/notes` ingest |

## `apps/storefront` only

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_WEB_ORIGIN` | Where login, the org hub and billing live (`https://mcloud.co.ke`) |
| `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` | Custom-domain management (`/api/store/domain`); the project id is the **storefront** project |

`apps/storefront/ENV.md` is the older per-app checklist; this file supersedes it where they differ.

## `apps/nuru` only

Nuru has its own database, bucket and session, so it shares none of the variables above except the
WorkOS client keys. Its list (Neon, B2, `IP_HASH_SALT`, and so on) is in
[`apps/nuru/ENV.md`](../apps/nuru/ENV.md). `WORKOS_COOKIE_DOMAIN` must be unset there.

## Retired

`AUTH0_*` is gone (Auth0 was removed). `GOOGLE_PLAY_HOBBY_SKU` and `GOOGLE_PLAY_PRO_SKU` (and the mobile `EXPO_PUBLIC_PLAY_*_SKU`) are gone with Google Play billing. Delete any remaining copies from Vercel and local files.
