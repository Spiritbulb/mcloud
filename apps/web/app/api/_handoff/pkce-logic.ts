// Pure PKCE (RFC 7636, S256) helpers for handoff tickets. Imports ONLY node
// builtins, for the same reason as ticket-id.ts.
import { createHash, timingSafeEqual } from 'node:crypto'

/** A S256 challenge is the base64url of a SHA-256 digest: exactly 43 chars. */
export function isValidChallenge(c: unknown): c is string {
  return typeof c === 'string' && /^[A-Za-z0-9_-]{43}$/.test(c)
}

export function challengeFromVerifier(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

/** Constant-time check that `verifier` hashes to `challenge`. */
export function verifierMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !verifier) return false
  const a = Buffer.from(challengeFromVerifier(verifier))
  const b = Buffer.from(challenge)
  return a.length === b.length && timingSafeEqual(a, b)
}
