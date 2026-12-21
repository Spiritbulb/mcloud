// app/settings/[slug]/blog/page.tsx

import { createClient, getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import { BlogSettingsClient } from './blog-client'
import type { BlogPost, BlogAuthor } from '@mcloud/themes/types'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { requireSettingsAccess } from '../settings-access'

interface Props {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}

export default async function BlogSettingsPage({ params }: Props) {
    await requireSettingsAccess(params)
    const { storeSlug: slug } = await params
    const store = await getStore(slug)
    if (!store) notFound()

    const supabase = await createClient()
    const plan = await getStorePlan(store.id)

    // Fetch posts (all, including drafts) + authors in parallel. This is the service-role client,
    // so RLS does not apply: access is checked by the settings layout, which does not render this
    // page for someone without access (settings-access.test.ts).
    const [{ data: posts }, { data: authors }] = await Promise.all([
        supabase
            .from('blog_posts')
            .select(`
                *,
                author:blog_authors (
                    id, name, bio, avatar_url, user_id,
                    store_id, created_at, updated_at
                )
            `)
            .eq('store_id', store.id)
            .order('created_at', { ascending: false }),

        supabase
            .from('blog_authors')
            .select('*')
            .eq('store_id', store.id)
            .order('name'),
    ])

    return (
        <BlogSettingsClient
            storeId={store.id}
            storeSlug={store.slug}
            posts={(posts ?? []) as BlogPost[]}
            authors={(authors ?? []) as BlogAuthor[]}
            plan={plan}
        />
    )
}