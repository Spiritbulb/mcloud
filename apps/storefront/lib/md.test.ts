// Blog posts render on app.mcloud.co.ke, the same origin as store settings, so a post must never
// carry script. The editor's preview (ReactMarkdown) already ignores raw HTML; the public page
// must match it (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownToHtml } from './md'

test('script tags in a post are not rendered', async () => {
    const html = await markdownToHtml('Hello\n\n<script>alert(1)</script>')
    assert.doesNotMatch(html, /<script/i)
})

test('inline event handlers in raw HTML are not rendered', async () => {
    const html = await markdownToHtml('<img src="x" onerror="alert(1)">')
    assert.doesNotMatch(html, /onerror/i)
})

test('javascript: links are not rendered as links', async () => {
    const html = await markdownToHtml('[click](javascript:alert(1))')
    assert.doesNotMatch(html, /href="javascript:/i)
})

test('ordinary Markdown still renders', async () => {
    const html = await markdownToHtml('# Title\n\nSome **bold** text and a [link](https://example.com).\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    assert.match(html, /<h1>Title<\/h1>/)
    assert.match(html, /<strong>bold<\/strong>/)
    assert.match(html, /<a href="https:\/\/example.com">link<\/a>/)
    assert.match(html, /<table>/)
})
