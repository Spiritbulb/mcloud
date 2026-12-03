// Pins a server agent release in the platform: rewrites AGENT_RELEASE (version, url, sha256) in
// apps/web/lib/server-agent/agent-cloud-init.ts. Run by .github/workflows/server-agent-release.yml after
// semantic-release cuts a release; the result goes out as a pull request. Usage:
//   node scripts/release/pin-agent-release.mjs <version> <sha256>
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const PIN_FILE = 'apps/web/lib/server-agent/agent-cloud-init.ts'
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/
const SHA256 = /^[0-9a-f]{64}$/

export function releaseUrl(version) {
  return `https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v${version}/mcloud-agent-linux-x64`
}

/** Returns `source` with AGENT_RELEASE set to this release. Throws on a bad version or hash, or if the block isn't found once. */
export function pinAgentRelease(source, { version, sha256 }) {
  if (!VERSION.test(version)) throw new Error(`not a release version: ${version}`)
  if (!SHA256.test(sha256)) throw new Error('sha256 must be 64 lowercase hex characters')
  const block = /(export const AGENT_RELEASE[^=]*=\s*\{)([^}]*)(\})/
  const matches = source.match(new RegExp(block, 'g'))
  if (!matches || matches.length !== 1) throw new Error('AGENT_RELEASE block not found exactly once')
  return source.replace(block, (_, open, body, close) => {
    const indent = /\n(\s*)version:/.exec(body)?.[1] ?? '  '
    const fields = [`version: '${version}'`, `url: '${releaseUrl(version)}'`, `sha256: '${sha256}'`]
    return `${open}\n${fields.map((f) => `${indent}${f},`).join('\n')}\n${close}`
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, sha256] = process.argv.slice(2)
  const before = readFileSync(PIN_FILE, 'utf8')
  writeFileSync(PIN_FILE, pinAgentRelease(before, { version, sha256 }))
  console.log(`pinned server agent ${version}`)
}
