# Nuru: one back end (decisions)

Status: decided 16 Dec 2026, not started. Nothing here is built yet.

## Why

Nuru runs on two back ends today. The phone app (nuru-mobile) uses chat and notes in `apps/web/app/api/mobile/{chat,notes}`
on mcloud's Supabase with Azure OpenAI. The web product (`apps/nuru`, nuru.spiritb.uk) runs on its own Neon database and
B2 with Claude. One product should have one database, one AI provider and one place where work lands, so that what is
built for the web reaches the phone.

## Decisions

1. **`apps/nuru` is the only Nuru back end.** The web chat and notes are retired, not ported.
2. **nuru-mobile is rebuilt as the phone version of `apps/nuru`.** None of today's chat or notes screens carry over.
3. **Existing chats and notes are deleted, not migrated.** No export, no read-only archive.
4. **Removal waits for the new app.** The web routes and the tables go about a month after the rebuilt app reaches
   production on Play, so old installs keep working until people have updated.

## The app, as proposed (to confirm before building)

- **News:** the same feed as the web home page (`GET /api/feed`, cursor paging), with pull to refresh.
- **Files:** the user's uploads and their status. Upload (`upload-url`, then PUT to B2, then `complete`) shows only when
  `canUpload` is true; otherwise a card to join the uploads waitlist (`/api/waitlist`).
- **File:** its pages; on any page, ask one question and get a cited answer (`POST /api/files/:id/ask`), with the same
  daily limit as the web.
- **Profile:** account from `GET /api/me`, and sign out.
- Sign-in stays as it is: `apps/nuru`'s `requireUser` already accepts the app's WorkOS bearer token.
- Ships as a Play store build through the release pipeline (new screens and likely a document picker are native changes).

## What gets removed afterwards

- `apps/web/app/api/mobile/chat/**` and `apps/web/app/api/mobile/notes/**`, with their tests.
- Supabase tables `nuru_chat_sessions`, `nuru_chat_messages`, `nuru_notes`, `nuru_note_chunks` and the notes storage
  bucket, through a dated file in `migrations/`.
- The `AZURE_OPENAI_*` and `AZURE_VISION_*` variables from the web project, once nothing reads them.
- CLEANUP's "Nuru" item (delete mcloud's Nuru code) is ticked off then.

## Approaches considered

- **Rebuild the app on `apps/nuru` (chosen).** One back end; the app follows the web product.
- **Port chat and notes into `apps/nuru`.** Keeps the app's features but adds a second product shape to `apps/nuru`
  that the web does not have. Rejected: the web product is the direction.
- **Keep both.** Rejected: two databases and two AI providers for one product.

## Open, to settle when building starts

- Whether existing users get a notice in the old app before their chats and notes disappear.
- The exact wait before removal (a month is the working figure), judged from Play's version stats.
