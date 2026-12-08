// Pure builder for the `pages` rows seeded when a store is created. Kept
// separate from stores.ts so it's unit-testable without a DB (the insert
// itself lives in createStoreForUser and is best-effort).
import { VERTICALS, type SeedSection } from '@mcloud/verticals'

export interface SeedPageRow {
  store_id: string
  slug: string
  title: string
  position: number
  is_published: true
  sections: SeedSection[]
}

/** The default `pages` rows for a new store. */
export function seedPageRows(storeId: string): SeedPageRow[] {
  return VERTICALS.shop.defaultPages.map((page) => ({
    store_id: storeId,
    slug: page.slug,
    title: page.title,
    position: page.position,
    is_published: true as const,
    sections: page.sections,
  }))
}
