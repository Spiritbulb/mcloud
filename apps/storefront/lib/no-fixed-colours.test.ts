import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Store pages wear the merchant's colour schemes, so a fixed colour (black, white, a grey,
// Tailwind's red or green, the admin's muted grey) is a colour the merchant cannot change and
// that breaks on a dark scheme. These files once had them; each is now a --sf-* token.
// White text over a photo is the one sanctioned exception: mark that line `sf-allow-fixed`.
const root = new URL('../../../', import.meta.url)
const S = 'apps/storefront/app/(storefront)/store/[slug]'
const FILES = [
  'apps/storefront/components/store/store-nav.tsx',
  'apps/storefront/components/store/WishlistButton.tsx',
  'apps/storefront/components/store/VerifyEmailCode.tsx',
  `${S}/account/login/page.tsx`,
  `${S}/account/register/page.tsx`,
  `${S}/account/layout.tsx`,
  `${S}/account/dashboard/page.tsx`,
  `${S}/orders/[orderNumber]/page.tsx`,
  'packages/themes/src/classic/CheckoutPage.tsx',
  'packages/themes/src/classic/ReviewsSection.tsx',
  'packages/themes/src/classic/ProductsPage.tsx',
  'packages/themes/src/classic/BlogPostPage.tsx',
  'packages/themes/src/classic/BlogListPage.tsx',
  'packages/themes/src/classic/ServiceDetailsPage.tsx',
  'apps/storefront/app/(storefront)/not-found.tsx',
  'packages/liquid/themes/classic/sections/collections-grid.liquid',
  'packages/liquid/themes/classic-2/sections/collections-grid.liquid',
  'packages/liquid/themes/soft/sections/collections-grid.liquid',
  'packages/liquid/themes/studio/sections/collections-grid.liquid',
  'packages/liquid/themes/classic/templates/products.liquid',
  'packages/liquid/themes/classic/sections/story.liquid',
  'packages/liquid/themes/classic/sections/columns.liquid',
  'packages/liquid/themes/classic/sections/faq.liquid',
  'packages/liquid/themes/classic/sections/testimonials.liquid',
  'packages/liquid/themes/classic/sections/contact.liquid',
  'packages/liquid/themes/classic/sections/location.liquid',
  'packages/liquid/themes/classic/sections/logos.liquid',
  'packages/liquid/themes/classic/sections/video.liquid',
  'packages/liquid/themes/classic/sections/promo.liquid',
  'packages/liquid/themes/classic/sections/shop-look.liquid',
  'packages/liquid/themes/classic/sections/signup.liquid',
  'packages/liquid/themes/classic/snippets/section-head.liquid',
  'packages/liquid/themes/classic/snippets/button.liquid',
  'packages/liquid/themes/classic/snippets/icon.liquid',
]
const FIXED = [
  /\b(bg|text|border|fill)-(black|white|gray-\d+|red-\d+|green-\d+|amber-\d+)\b/,
  /#4CAF50|#ef4444|#425e7b/i,
  /text-muted-foreground/,
]

const found: string[] = []
for (const file of FILES) {
  const lines = readFileSync(new URL(file, root), 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (line.includes('sf-allow-fixed')) return
    for (const re of FIXED) {
      const m = line.match(re)
      if (m) found.push(`${file}:${i + 1} ${m[0]}`)
    }
  })
}
assert.deepEqual(found, [], `fixed colours on store pages:\n${found.join('\n')}`)

console.log('no-fixed-colours.test.ts OK')
