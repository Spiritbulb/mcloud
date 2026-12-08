// The store's colours for a public page render. Server-only (reads store_themes through the
// cached public query), so it is safe on the cached store pages: no cookies, no headers.
import { getStoreTheme } from './store-queries'
import { effectiveColorSystem } from './color-legacy-logic'
import type { ColorSystem } from './color-logic'

export async function storeColors(storeId: string, settings: unknown): Promise<ColorSystem> {
  const mode = settings && typeof settings === 'object' ? (settings as { colorMode?: unknown }).colorMode : undefined
  return effectiveColorSystem(await getStoreTheme(storeId), typeof mode === 'string' ? mode : undefined)
}
