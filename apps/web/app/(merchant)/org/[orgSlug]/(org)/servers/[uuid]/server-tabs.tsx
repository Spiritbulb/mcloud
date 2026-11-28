'use client'

import { usePathname } from 'next/navigation'
import { Tabs, type TabItem } from '@mcloud/ui/kit/tabs'
import type { PanelTabs } from '@/lib/server-agent/panel-gate'

export default function ServerTabs({ basePath, tabs }: { basePath: string; tabs: PanelTabs }) {
    const pathname = usePathname()
    const items: TabItem[] = [
        { id: 'overview', label: 'Overview', href: basePath },
        ...(tabs.apps ? [{ id: 'apps', label: 'Apps', href: `${basePath}/apps` }] : []),
        ...(tabs.network ? [{ id: 'network', label: 'Domains and network', href: `${basePath}/network` }] : []),
    ]
    const value = pathname.startsWith(`${basePath}/apps`) ? 'apps' : pathname.startsWith(`${basePath}/network`) ? 'network' : 'overview'
    return <Tabs items={items} value={value} label="Server sections" />
}
