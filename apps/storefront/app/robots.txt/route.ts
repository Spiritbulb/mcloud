import { isStaging } from '@mcloud/merchant/deploy-env'

// The storefront has never served a robots.txt in production (it is a 404, so every store page
// may be crawled) and still doesn't. Staging shares the live stores' data, so it shuts every
// crawler out. Static: the setting is inlined at build.
export function GET(): Response {
    if (!isStaging()) return new Response('Not found', { status: 404 })
    return new Response('User-agent: *\nDisallow: /\n', {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
}
