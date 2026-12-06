// lib/auth/index.ts
// The auth provider: WorkOS AuthKit (the only one; the adapter layer was removed 2026-12-04).
// Web and storefront: legacy Auth0 linking on, externalId-first ids (AGENTS.md "Identity").
import { createWorkosProvider } from './providers/workos'
import { ensureLinked } from './legacy-link'

export const provider = createWorkosProvider({ link: ensureLinked, canonicalId: 'external' })
export type { AuthUser, AuthSession, LoginEvent } from './types'
