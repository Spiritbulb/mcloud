// The agent release job builds and hashes the binary that runs as root on customers' servers,
// holding a contents:write token. Dependency install scripts must not run in that job: one could
// alter the source before the build, and the published hash would match the altered binary
// (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const workflow = readFileSync(
    path.join(import.meta.dirname, '..', '..', '..', '..', '.github', 'workflows', 'server-agent-release.yml'),
    'utf8',
)

test('every npm install in the agent release job skips install scripts', () => {
    const installs = workflow.split('\n').filter((l) => /\bnpm (ci|install|i)\b/.test(l))
    assert.ok(installs.length > 0, 'expected an npm install step')
    for (const l of installs) assert.match(l, /--ignore-scripts\b/, `runs install scripts: ${l.trim()}`)
})
