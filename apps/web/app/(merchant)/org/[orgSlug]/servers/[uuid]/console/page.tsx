// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/console/page.tsx
// A terminal on the server, in the browser. Sample until the agent can open a shell (panel-gate.ts);
// the SSH command underneath is real.
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { CopyableText } from '@/components/copy'
import { loadServerPanel } from '@/lib/server-panel-page'
import { sampleConsole } from '@/lib/server-samples'
import { sshCommand } from '@/lib/new-server-logic'
import { isReverbUpcloud } from '@/lib/upcloud'
import SampleNotice from '../sample-notice'

export default async function ServerConsolePage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, sources, ip, ctx } = await loadServerPanel(orgSlug, uuid)
    if (!sources.console) notFound()
    if (!server) return null // the layout is already showing why
    if (!ctx.canManage) return <Notice tone="info">Only an owner or admin can open a console on the server.</Notice>
    // Reverb test VMs have private addresses, so ssh goes through the reverb host (as on Overview).
    const sshJump = isReverbUpcloud() ? process.env.REVERB_UPCLOUD_SSH_JUMP?.trim() || 'bentley@reverb' : undefined
    const lines = sampleConsole(server.hostname, ip ?? '203.0.113.24')

    return (
        <div className="space-y-6">
            <PageHeader title="Console" description="A root shell on the server, in your browser. Everything you type runs on the server." />
            {sources.console === 'sample' && <SampleNotice what="The browser console" />}

            <section aria-label="Terminal" className="overflow-hidden rounded-lg border border-border bg-[#0d1117] shadow-sm">
                <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                    <span className="ml-2 truncate font-mono text-[12px] text-white/60">root@{server.hostname}</span>
                </div>
                <pre className="h-[50vh] overflow-auto p-4 font-mono text-[13px] leading-relaxed text-[#e6edf3]">
                    {lines.map((l, i) => (
                        <div key={i} className="whitespace-pre">
                            {l.startsWith('root@') ? (
                                <>
                                    <span className="text-[#7ee787]">{l.slice(0, l.indexOf('#') + 1)}</span>
                                    {l.slice(l.indexOf('#') + 1)}
                                    {i === lines.length - 1 && <span className="ml-px inline-block h-[1.1em] w-[0.55em] translate-y-[0.15em] animate-pulse bg-[#e6edf3]" />}
                                </>
                            ) : l || ' '}
                        </div>
                    ))}
                </pre>
            </section>

            {ip && (
                <Panel title="Prefer your own terminal?">
                    <div className="space-y-2">
                        <CopyableText text={sshCommand(server.hostname, ip, sshJump)} />
                        <p className="text-[13px] text-muted-foreground">Uses the key file you downloaded when you created the server.</p>
                    </div>
                </Panel>
            )}
        </div>
    )
}
