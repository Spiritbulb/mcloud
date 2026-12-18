// Pins the shopper entry's import graph: it must stay isolated from merchant
// identity (WORKOS_* env, wos-session cookie, providers/workos) and the db package.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

function resolveRelative(from: string, spec: string): string {
    const base = path.resolve(path.dirname(from), spec)
    for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (existsSync(c) && c.match(/\.tsx?$/)) return c
    }
    throw new Error(`cannot resolve ${spec} from ${from}`)
}

function reachable(entry: string): Map<string, string> {
    const seen = new Map<string, string>()
    const stack = [entry]
    while (stack.length) {
        const file = stack.pop()!
        if (seen.has(file)) continue
        const src = readFileSync(file, 'utf8')
        seen.set(file, src)
        // static imports/exports and dynamic import()
        const re = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g
        for (const m of src.matchAll(re)) {
            if (m[1].startsWith('.')) stack.push(resolveRelative(file, m[1]))
        }
    }
    return seen
}

const graph = reachable(path.join(here, 'shopper.ts'))

test('shopper graph never reaches merchant identity or the db', () => {
    const files = [...graph.keys()].map((f) => path.relative(here, f))
    assert.ok(files.includes('shopper-logic.ts'), 'walk did not follow ./shopper-logic')
    for (const [file, src] of graph) {
        const rel = path.relative(here, file)
        for (const banned of ['@mcloud/db', './index', './server', './providers/workos', '@workos-inc/authkit-nextjs']) {
            assert.ok(!src.includes(`'${banned}'`) && !(banned === '@mcloud/db' && src.includes(banned)), `${rel} imports ${banned}`)
        }
        assert.ok(!/process\.env\.WORKOS_/.test(src), `${rel} reads WORKOS_*`)
        assert.ok(!src.includes("'wos-session'"), `${rel} mentions wos-session`)
    }
})
