// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/settings/page.tsx
// The server's settings: name and size (sample until they are wired to UpCloud), the panel agent,
// and Delete. An own server has no name or size to change here and is removed from mcloud instead
// of deleted. Changing anything needs owner or admin; the actions re-check that on the server.
import { Button } from '@mcloud/ui/kit/button'
import { Field, FormActions, FormGrid, TextInput } from '@mcloud/ui/kit/form'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { cn } from '@mcloud/ui/utils'
import { loadServerPanel } from '@/lib/server-panel-page'
import { AGENT_RELEASE } from '@/lib/server-agent/agent-cloud-init'
import { canUpdateFromPanel } from '@/lib/server-agent/update-logic'
import { SAMPLE_PLANS } from '@/lib/server-samples'
import ReinstallAgent from '../reinstall-agent'
import UpdateAgent from '../update-agent'
import SampleNotice from '../sample-notice'
import DeleteServer from './delete-server'
import RemoveOwnServer from './remove-own-server'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 py-1.5 text-[14px]">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 truncate text-right text-foreground">{children}</dd>
        </div>
    )
}

export default async function ServerSettingsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, kind, ctx, sources, health, panelState, agentVersion, liveness } = await loadServerPanel(orgSlug, uuid)
    if (!server) return null // the layout is already showing why
    const own = kind === 'own'
    const sample = sources.serverSettings === 'sample' && !own
    // An own server is always "running" as far as the agent goes: reinstalling is how to revive it.
    const running = own || server.state === 'started'
    const currentPlan = server.plan

    return (
        <div className="space-y-6">
            <PageHeader title="Settings" description={ctx.canManage ? undefined : 'Only an owner or admin can change these.'} />

            {sample && (
                <>
                    <SampleNotice what="Renaming and resizing" />
                    <Panel
                        title="Name"
                        footer={<FormActions><Button variant="primary" disabled>Save</Button></FormActions>}
                    >
                        <FormGrid columns={2}>
                            <Field label="Server name" hint="Shown in the panel and on your bill.">
                                <TextInput defaultValue={server.title} disabled />
                            </Field>
                            <Field label="Hostname" hint="The name the server knows itself by. Changing it needs a restart.">
                                <TextInput defaultValue={server.hostname} disabled className="font-mono" />
                            </Field>
                        </FormGrid>
                    </Panel>

                    <Panel
                        title="Size"
                        description="A bigger size takes effect after a restart. The disk can grow but never shrink."
                        footer={<FormActions><Button variant="primary" disabled>Resize</Button></FormActions>}
                    >
                        <ul className="grid gap-2 sm:grid-cols-2">
                            {SAMPLE_PLANS.map((p) => {
                                const current = p.name === currentPlan
                                return (
                                    <li
                                        key={p.name}
                                        className={cn(
                                            'rounded-md border px-3 py-2.5 text-[14px]',
                                            current ? 'border-primary bg-primary/5' : 'border-border',
                                        )}
                                    >
                                        <div className="flex items-baseline justify-between gap-3">
                                            <span className="font-medium text-foreground">{p.cores} vCPU, {p.memoryGb} GB</span>
                                            {current ? (
                                                <span className="text-[12px] font-medium text-primary">Current</span>
                                            ) : (
                                                <span className="text-[13px] text-muted-foreground">KES {p.monthlyKes.toLocaleString('en-KE')} a month</span>
                                            )}
                                        </div>
                                        <p className="text-[13px] text-muted-foreground">{p.diskGb} GB disk</p>
                                    </li>
                                )
                            })}
                        </ul>
                        {!SAMPLE_PLANS.some((p) => p.name === currentPlan) && (
                            <p className="mt-3 text-[13px] text-muted-foreground">
                                This server is on <span className="font-mono">{currentPlan}</span>.
                            </p>
                        )}
                    </Panel>
                </>
            )}

            <Panel title="Panel agent" description="The small program on the server that this panel talks to.">
                {panelState === 'on' ? (
                    <div className="space-y-4">
                        <dl className="divide-y divide-border">
                            <Row label="Version">
                                {agentVersion ?? 'Unknown'}
                                {canUpdateFromPanel(health, AGENT_RELEASE, ctx.canManage) && (
                                    <UpdateAgent orgSlug={orgSlug} uuid={uuid} to={AGENT_RELEASE.version} />
                                )}
                            </Row>
                            <Row label="Status">
                                {health ? 'Connected' : liveness === 'silent' ? 'Not heard from' : running ? 'Not answering' : 'Server stopped'}
                            </Row>
                        </dl>
                        {ctx.canManage && running && (
                            <div className="space-y-2 border-t border-border pt-4">
                                <p className="text-[13px] text-muted-foreground">
                                    If the agent stops answering, reinstall it. Your apps and data are not touched.
                                </p>
                                <ReinstallAgent orgSlug={orgSlug} uuid={uuid} />
                            </div>
                        )}
                    </div>
                ) : panelState === 'installing' ? (
                    <p className="text-[14px] text-muted-foreground">Installing the panel agent…</p>
                ) : (
                    <div className="space-y-3">
                        <p className="text-[14px] text-muted-foreground">This server has no panel agent.</p>
                        {ctx.canManage && running && <ReinstallAgent orgSlug={orgSlug} uuid={uuid} />}
                    </div>
                )}
            </Panel>

            {ctx.canManage && own && (
                <Panel
                    title="Remove from mcloud"
                    description="The panel forgets this server and its agent stops connecting. Nothing on the machine is deleted."
                    className="border-red-300/70 dark:border-red-500/30"
                >
                    <RemoveOwnServer orgSlug={orgSlug} uuid={uuid} title={server.title} />
                </Panel>
            )}

            {ctx.canManage && !own && (
                <Panel
                    title="Delete server"
                    description="Deletes the server and its disk for good, with everything on it. Billing stops at once."
                    className="border-red-300/70 dark:border-red-500/30"
                >
                    <DeleteServer orgSlug={orgSlug} uuid={uuid} title={server.title} disabled={server.state === 'maintenance'} />
                </Panel>
            )}
        </div>
    )
}
