import type { Metadata } from 'next'
import { getActiveStoreRow } from '@/lib/store-queries'

interface Props {
    params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params

    const store = await getActiveStoreRow(slug)
    if (!store) return { title: 'Services' }

    return {
        title: `Services — ${store.name}`,
        description: store.description ?? `Browse services offered by ${store.name}`,
    }
}

export default function ServicesLayout({ children }: { children: React.ReactNode }) {
    return <>{children}</>
}
