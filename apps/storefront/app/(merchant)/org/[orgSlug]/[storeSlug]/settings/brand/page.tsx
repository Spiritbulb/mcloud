import type { Metadata } from 'next'
import { getStore, createClient } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import BrandSettingsPage from './brand-settings-page'
import { draftFromStore } from './brand-logic'
import { resolveThemeId } from '@/lib/store-themes'
import ThemeUpgradePanel from '../theme-upgrade-panel'
import { requireSettingsAccess } from '../settings-access'

export const metadata: Metadata = {
    title: 'Look',
}

export default async function BrandPage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { orgSlug, storeSlug: slug } = await params
    const store = await getStore(slug)
    if (!store) notFound()

    const supabase = await createClient()
    const { data: theme } = await supabase
        .from('store_themes')
        .select('colors, primary_color, accent_color, background_color, foreground_color, muted_color, dark_primary_color, dark_background_color, dark_foreground_color, dark_muted_color, dark_accent_color, heading_font, body_font')
        .eq('store_id', store.id)
        .maybeSingle()

    const settings = (store.settings ?? {}) as Record<string, unknown>
    return (
        <BrandSettingsPage
            upgrade={<ThemeUpgradePanel slug={store.slug} orgSlug={orgSlug} themeId={resolveThemeId(settings)} />}
            orgSlug={orgSlug}
            slug={store.slug}
            storeId={store.id}
            name={store.name}
            initial={draftFromStore(store, settings)}
            theme={theme}
            colorMode={typeof settings.colorMode === 'string' ? settings.colorMode : null}
        />
    )
}
