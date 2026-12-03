import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// @next/mdx's loader replaces `plugin[0]` in place when a plugin is given as ['name', options].
// That mutates the Turbopack rule inside the live config, Turbopack sees a changed config on every
// request, and `next dev` reloads the page in a loop ("HMR hash mismatch"). A bare string plugin
// is resolved into a local variable instead, so plugins must be listed as plain strings.
test('MDX plugins are listed as plain strings', () => {
    const src = readFileSync(new URL('./next.config.ts', import.meta.url), 'utf8')
    const options = src.match(/createMDX\(\{([\s\S]*?)\}\)/)?.[1] ?? ''
    assert.ok(options.includes('remarkPlugins'), 'expected the MDX options to list remark plugins')
    assert.doesNotMatch(options, /Plugins:\s*\[\s*\[/, 'a plugin is wrapped in an array')
})

// In a production build /auth/login never renders: these redirects send it straight to spiritb.uk.
// On staging they must carry env=staging, or spiritb.uk hands the person back to production.
async function loginRedirects(deployEnv: string | undefined) {
    const saved = { node: process.env.NODE_ENV, deploy: process.env.NEXT_PUBLIC_DEPLOY_ENV }
    const env = process.env as Record<string, string | undefined>
    env.NODE_ENV = 'production'
    if (deployEnv === undefined) delete env.NEXT_PUBLIC_DEPLOY_ENV
    else env.NEXT_PUBLIC_DEPLOY_ENV = deployEnv
    try {
        const { default: config } = await import('./next.config')
        const all = (await config.redirects?.()) ?? []
        return all.filter((r) => r.source === '/auth/login').map((r) => r.destination)
    } finally {
        env.NODE_ENV = saved.node
        if (saved.deploy === undefined) delete env.NEXT_PUBLIC_DEPLOY_ENV
        else env.NEXT_PUBLIC_DEPLOY_ENV = saved.deploy
    }
}

test('login redirects go to spiritb.uk without an env outside staging', async () => {
    const dests = await loginRedirects(undefined)
    assert.equal(dests.length, 3)
    for (const d of dests) {
        assert.ok(d.startsWith('https://spiritb.uk/go/mcloud?to='), d)
        assert.ok(!d.includes('env='), d)
    }
})

test('login redirects on staging ask spiritb.uk to hand back to staging', async () => {
    const dests = await loginRedirects('staging')
    assert.equal(dests.length, 3)
    for (const d of dests) assert.ok(d.endsWith('&env=staging'), d)
})
