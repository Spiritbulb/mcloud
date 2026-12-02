// packages/agent-protocol/src/update-offer.ts
// Agent updates offered in the heartbeat answer (docs/server-agent.md, "Self-update"). The offer is
// signed with the platform's Ed25519 key, the same key that signs requests, so an agent installs only
// a binary whose URL and hash the platform chose. Uses node:crypto, so server code only.
import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto'

export const UPDATE_PROTOCOL = 'mcloud-agent-update-v1'

export type AgentRelease = { version: string; url: string; sha256: string }
export type UpdateOffer = AgentRelease & { signature: string }

const VERSION = /^\d+(\.\d+)*$/

/** Whether a is newer than b. Dotted numbers; "dev" (or anything else) is never newer, and is older than any version. */
export function isNewerVersion(a: string, b: string): boolean {
  if (!VERSION.test(a)) return false
  if (!VERSION.test(b)) return true
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

/** Shared with the Go agent through vectors/update.json. */
export const VERSION_CASES: { a: string; b: string; newer: boolean }[] = [
  { a: '0.3.0', b: '0.2.0', newer: true },
  { a: '0.10.0', b: '0.9.9', newer: true },
  { a: '1.0.0', b: '0.99.99', newer: true },
  { a: '0.2.0', b: '0.2.0', newer: false },
  { a: '0.2', b: '0.2.0', newer: false },
  { a: '0.2.1', b: '0.2', newer: true },
  { a: '0.2.0', b: '0.3.0', newer: false },
  { a: '0.3.0', b: 'dev', newer: true },
  { a: 'dev', b: '0.1.0', newer: false },
  { a: 'x', b: '0.1.0', newer: false },
]

export function updateOfferCanonical(serverUuid: string, r: AgentRelease): string {
  return [UPDATE_PROTOCOL, serverUuid, r.version, r.url, r.sha256].join('\n')
}

export function signUpdateOffer(privateKey: KeyObject, serverUuid: string, r: AgentRelease): UpdateOffer {
  const signature = sign(null, Buffer.from(updateOfferCanonical(serverUuid, r)), privateKey).toString('base64url')
  return { version: r.version, url: r.url, sha256: r.sha256, signature }
}

export function verifyUpdateOffer(publicKeyPems: string[], serverUuid: string, o: UpdateOffer): boolean {
  const msg = Buffer.from(updateOfferCanonical(serverUuid, o))
  const sig = Buffer.from(o.signature, 'base64url')
  return publicKeyPems.some((pem) => {
    try {
      return verify(null, msg, createPublicKey(pem), sig)
    } catch {
      return false
    }
  })
}
