import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Both org layouts read the org with the service-role client and render it (the shell shows its name
// and logo), so each must 404 a signed-in user who is not a member, not leave that to the pages.
const dir = path.dirname(fileURLToPath(import.meta.url))

for (const file of ['layout.tsx', '(org)/layout.tsx']) {
    test(`${file} 404s non-members`, () => {
        const src = readFileSync(path.join(dir, file), 'utf8')
        assert.match(src, /if \(!\(await loadMembership\(org\.id, session\.user\.id\)\)\) notFound\(\)/)
    })
}
