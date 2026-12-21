import type { Metadata } from 'next'
import { getActiveStoreRow } from '@/lib/store-queries'

interface Props {
    params: Promise<{ slug: string; itemSlug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug, itemSlug } = await params

    const store = await getActiveStoreRow(slug)
    if (!store) return { title: 'Service' }

    return {
        title: `${store.name}`,
    }
}

export default function ServiceItemLayout({ children }: { children: React.ReactNode }) {
    return <>{children}</>
}
