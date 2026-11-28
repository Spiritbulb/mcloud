'use client'

import { usePathname } from 'next/navigation'
import { Tabs, type TabItem } from '@mcloud/ui/kit/tabs'

export default function ServerTabs({ basePath }: { basePath: string }) {
    const pathname = usePathname()
    const items: TabItem[] = [
        { id: 'overview', label: 'Overview', href: basePath },
        { id: 'apps', label: 'Apps', href: `${basePath}/apps` },
        { id: 'network', label: 'Domains and network', href: `${basePath}/network` },
    ]
    const value = pathname.startsWith(`${basePath}/apps`) ? 'apps' : pathname.startsWith(`${basePath}/network`) ? 'network' : 'overview'
    return <Tabs items={items} value={value} label="Server sections" />
}
