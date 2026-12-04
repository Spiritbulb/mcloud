// Every admin write is audited (AGENTS.md). This pins it for routes: any admin route with a
// state-changing handler must call recordAudit(). The docs editor and the Reach admin routes once
// skipped it, payouts included (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const APP = path.join(import.meta.dirname, '..', 'app', 'api')

function routes(dir: string): string[] {
    const out: string[] = []
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name)
        if (statSync(p).isDirectory()) out.push(...routes(p))
        else if (name === 'route.ts') out.push(p)
    }
    return out
}

const ADMIN_ROUTES = [
    ...routes(path.join(APP, 'admin')),
    ...routes(path.join(APP, 'mobile', 'reach', 'admin')),
    path.join(APP, 'docs', 'route.ts'),
]

test('every state-changing admin route records an audit entry', () => {
    const missing = ADMIN_ROUTES.filter((f) => {
        const src = readFileSync(f, 'utf8')
        const writes = /export async function (POST|PATCH|PUT|DELETE)\b/.test(src)
        return writes && !/recordAudit\(/.test(src)
    })
    assert.deepEqual(missing.map((f) => path.relative(APP, f)), [])
})
