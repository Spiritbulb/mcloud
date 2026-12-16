'use client'

import { usePathname } from 'next/navigation'
import { useTheme } from 'next-themes'
import { AppShell, ContextSwitcher } from '@mcloud/ui/kit/app-shell'
import { Status } from '@mcloud/ui/kit/badge'
import { activeNavId, findNavItem, type ShellNavSection } from '@mcloud/ui/kit/nav-logic'
import type { ShellUserInfo } from '../../load-org'
import type { SwitcherServer } from '@/lib/servers-db'
import { STATE_TONE, stateLabel } from '@/lib/server-state'
import { ownStateLabel } from '@/lib/own-server-logic'
import PowerActions from './power-actions'

/** The server panel's frame: the shared AppShell with this server's sections and a server switcher. */
export default function ServerShell({
    children,
    orgSlug,
    orgName,
    uuid,
    basePath,
    sections,
    user,
    server,
    servers,
    canManage,
    canCreateCloud,
    own,
}: {
    children: React.ReactNode
    orgSlug: string
    orgName: string
    uuid: string
    basePath: string
    sections: ShellNavSection[]
    user: ShellUserInfo
    /** Null when UpCloud could not be reached; the page shows why. */
    server: { title: string; state: string; location: string } | null
    servers: SwitcherServer[]
    canManage: boolean
    /** Whether new cloud servers can be created here (MCLOUD_CLOUD_SERVERS). */
    canCreateCloud: boolean
    /** An own server: online or offline, and no power actions (mcloud does not control its power). */
    own: boolean
}) {
    const pathname = usePathname()
    const { resolvedTheme, setTheme } = useTheme()
    const activeId = activeNavId(sections, pathname, 'overview')
    const active = findNavItem(sections, activeId)
    const org = `/org/${orgSlug}`
    const title = server?.title ?? 'Server'
    const label = (state: string, isOwn?: boolean) => (isOwn ? ownStateLabel(state) : stateLabel(state))

    const context = (
        <ContextSwitcher
            name={title}
            detail={server ? `${label(server.state, own)} · ${server.location}` : undefined}
            menuLabel="Switch server"
            options={servers.map((s) => ({
                key: s.uuid,
                name: s.title,
                detail: label(s.state, s.own),
                // Keep the section when switching, so Firewall on one server opens Firewall on the next.
                href: pathname.replace(basePath, `${org}/servers/${s.uuid}`),
            }))}
            links={[
                { label: 'All servers', href: `${org}/servers`, icon: 'dns' },
                ...(canManage && canCreateCloud ? [{ label: 'Create server', href: `${org}/servers/new`, icon: 'add' }] : []),
            ]}
        />
    )

    return (
        <AppShell
            sections={sections}
            activeId={activeId}
            brandHref={org}
            context={context}
            user={user}
            menuLinks={[
                { label: orgName, href: org, icon: 'home' },
                { label: 'Billing', href: `${org}/billing`, icon: 'credit_card' },
            ]}
            signOutHref="/auth/logout"
            crumbs={[
                { label: orgName, href: org },
                { label: 'Servers', href: `${org}/servers` },
                { label: title, href: basePath },
                { label: active?.label ?? 'Overview' },
            ]}
            actions={
                server && (
                    <div className="flex items-center gap-2">
                        <span className="max-sm:hidden">
                            <Status tone={STATE_TONE[server.state] ?? 'neutral'}>{label(server.state, own)}</Status>
                        </span>
                        {canManage && !own && <PowerActions orgSlug={orgSlug} uuid={uuid} state={server.state} />}
                    </div>
                )
            }
            onToggleTheme={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        >
            {children}
        </AppShell>
    )
}
