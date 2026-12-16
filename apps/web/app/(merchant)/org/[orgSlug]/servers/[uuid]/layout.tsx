// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/layout.tsx
// The server panel's own frame: a sidebar of this server's sections, a switcher between the org's
// servers, and the power controls in the header. It sits outside the org's (org) group so the org
// sidebar does not wrap it. loadServerPanel authorizes (404 unless the person is in the org and the
// server is the org's) before anything reaches the client shell. The pages still load and authorize
// for themselves: a layout does not guard a page.
import { Notice } from '@mcloud/ui/kit/notice'
import { getSession } from '@mcloud/auth/server'
import { loadServerPanel } from '@/lib/server-panel-page'
import { agentMode } from '@/lib/server-agent'
import { serverNav } from '@/lib/server-agent/panel-gate'
import { listOrgServersForSwitcher, type SwitcherServer } from '@/lib/servers-db'
import { ZONE_META } from '@/lib/new-server-logic'
import { loadShellUser } from '../../load-org'
import ServerShell from './server-shell'
import { cloudServersEnabled } from '@/lib/cloud-servers'

export default async function ServerLayout({
    children,
    params,
}: {
    children: React.ReactNode
    params: Promise<{ orgSlug: string; uuid: string }>
}) {
    const { orgSlug, uuid } = await params
    const { server, loadError, ctx, sources, basePath, kind } = await loadServerPanel(orgSlug, uuid)
    const session = await getSession()
    const [user, servers] = await Promise.all([
        loadShellUser(session!.user), // loadServerPanel has already redirected when there is no session
        listOrgServersForSwitcher(ctx.org.id).catch((e): SwitcherServer[] => {
            console.error('[server shell] listing servers for the switcher failed', e)
            return []
        }),
    ])
    const zone = server ? ZONE_META[server.zone] : undefined

    return (
        <ServerShell
            orgSlug={orgSlug}
            orgName={ctx.org.name}
            uuid={uuid}
            basePath={basePath}
            sections={serverNav(basePath, sources)}
            user={user}
            server={server && {
                title: server.title,
                state: server.state,
                location: kind === 'own' ? 'Own server' : zone ? `${zone.city}, ${zone.country}` : server.zone,
            }}
            own={kind === 'own'}
            servers={servers}
            canManage={ctx.canManage}
            canCreateCloud={cloudServersEnabled()}
        >
            <div className="space-y-6">
                {loadError && <Notice tone="error">{loadError}</Notice>}
                {agentMode() === 'mock' && (
                    <Notice tone="warning">
                        This panel is talking to the mock agent. Nothing you do here changes a real server.
                    </Notice>
                )}
                {children}
            </div>
        </ServerShell>
    )
}
