// packages/agent-protocol/src/update-offer.ts
// Agent updates offered in the heartbeat answer (docs/server-agent.md, "Self-update"). The offer is
// signed with the platform's Ed25519 key, the same key that signs requests, so an agent installs only
// a binary whose URL and hash the platform chose. Uses node:crypto, so server code only.
import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto'

export const UPDATE_PROTOCOL = 'mcloud-agent-update-v1'

export type AgentRelease = { version: string; url: string; sha256: string }
export type UpdateOffer = AgentRelease & { signature: string }

// Dotted numbers with an optional semver pre-release (`0.5.0-rc.1`), as semantic-release cuts them on staging.
const VERSION = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*))?$/

function compareNumbers(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

/** Semver pre-release precedence: numeric identifiers compare as numbers and rank below text ones. */
function comparePrerelease(a: string[], b: string[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1
    if (i >= b.length) return 1
    const x = a[i]
    const y = b[i]
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      if (Number(x) !== Number(y)) return Number(x) > Number(y) ? 1 : -1
    } else if (xn !== yn) {
      return xn ? -1 : 1
    } else if (x !== y) {
      return x > y ? 1 : -1
    }
  }
  return 0
}

/**
 * Whether a is newer than b, by semver precedence: `0.5.0-rc.1` > `0.4.0`, `0.5.0-rc.2` > `0.5.0-rc.1`,
 * `0.5.0` > `0.5.0-rc.9`. "dev" (or anything else that isn't a version) is never newer, and is older than any version.
 */
export function isNewerVersion(a: string, b: string): boolean {
  const ma = VERSION.exec(a)
  if (!ma) return false
  const mb = VERSION.exec(b)
  if (!mb) return true
  const core = compareNumbers(ma[1].split('.').map(Number), mb[1].split('.').map(Number))
  if (core !== 0) return core > 0
  const pa = ma[2]
  const pb = mb[2]
  if (pa === undefined) return pb !== undefined // a release is newer than its own pre-releases
  if (pb === undefined) return false
  return comparePrerelease(pa.split('.'), pb.split('.')) > 0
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
  // Pre-releases cut on staging (semver precedence).
  { a: '0.5.0-rc.1', b: '0.4.0', newer: true },
  { a: '0.4.0', b: '0.5.0-rc.1', newer: false },
  { a: '0.5.0-rc.2', b: '0.5.0-rc.1', newer: true },
  { a: '0.5.0-rc.10', b: '0.5.0-rc.9', newer: true },
  { a: '0.5.0-rc.1', b: '0.5.0-rc.1', newer: false },
  { a: '0.5.0', b: '0.5.0-rc.9', newer: true },
  { a: '0.5.0-rc.9', b: '0.5.0', newer: false },
  { a: '0.5.0-rc', b: '0.5.0-rc.1', newer: false },
  { a: '0.5.0-rc.1', b: '0.5.0-rc', newer: true },
  { a: '0.5.0-rc.1', b: 'dev', newer: true },
  { a: '0.5.0-', b: '0.4.0', newer: false },
  { a: '0.5.0-rc..1', b: '0.4.0', newer: false },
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
