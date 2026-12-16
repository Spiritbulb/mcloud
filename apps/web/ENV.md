# Web environment

Names only, never values. Copy to `apps/web/.env.local` and fill in (`vercel env pull` fetches them if you
have access). Purposes are in [docs/environment.md](../../docs/environment.md). Shared names must match
`apps/storefront` where noted.

```sh
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY=   # set both publishable names
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=                                    # only for npm run db:migrate / db:status (repo root .env)

WORKOS_API_KEY=
WORKOS_CLIENT_ID=
WORKOS_COOKIE_PASSWORD=              # MUST match apps/storefront
WORKOS_COOKIE_DOMAIN=                # .mcloud.co.ke in production
NEXT_PUBLIC_WORKOS_REDIRECT_URI=

PREVIEW_SECRET=                      # MUST match apps/storefront
REVALIDATE_SECRET=                   # MUST match apps/storefront
NEXT_PUBLIC_STOREFRONT_ORIGIN=
NEXT_PUBLIC_ADMIN_ORIGIN=
NEXT_PUBLIC_APP_URL=
NEXT_PUBLIC_SITE_ORIGIN=

RESEND_API_KEY=
PALPLUSS_API_KEY=
PAYPAL_CLIENT_ID=
PAYPAL_CLIENT_SECRET=
PAYPAL_MODE=
DARAJA_ENV=

WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_BUSINESS_NUMBER=
WHATSAPP_VERIFY_TOKEN=

PARTNER_AUTH_SECRET=
HANDOFF_ENC_KEY=
B2_ENDPOINT=
B2_REGION=
B2_BUCKET=
B2_KEY_ID=
B2_APPLICATION_KEY=

VERCEL_TOKEN=
VERCEL_PROJECT_ID=
UPCLOUD_API_TOKEN=                   # UpCloud, or the reverb stand-in's token when UPCLOUD_API_BASE is set
UPCLOUD_API_BASE=                    # dev/staging only: the reverb stand-in; never in production
REVERB_UPCLOUD_ORGS=
REVERB_UPCLOUD_SSH_JUMP=
MCLOUD_CLOUD_SERVERS=                # on to allow creating new UpCloud servers; off (unset) for now, own servers only
SERVER_AGENT_SIGNING_KEY=            # per deployment; agents trust only the key they enrolled with
SERVER_AGENT_MODE=                   # mock in local dev only; never in production
SERVER_AGENT_INSTALL=
SERVER_AGENT_PLATFORM_URL=
SERVER_AGENT_PREPARED_TEMPLATES=
SERVER_AGENT_EXTRA_PUBLIC_KEYS=
SERVER_AGENT_RELAY_URL=              # https://relay.mcloud.co.ke in production
SERVER_AGENT_RELAY_SECRET=           # MUST match the relay Worker's RELAY_SECRET
SERVERS_CRON_SECRET=
AZURE_OPENAI_ENDPOINT=
AZURE_OPENAI_API_KEY=
AZURE_OPENAI_CHAT_DEPLOYMENT=
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=
AZURE_VISION_ENDPOINT=
AZURE_VISION_API_KEY=
ANTHROPIC_API_KEY=
```

`docs/environment.md` is the source of truth; if a name is missing here, add it in both places.
