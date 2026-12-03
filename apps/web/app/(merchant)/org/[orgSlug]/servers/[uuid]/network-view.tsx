'use client'

import { useState } from 'react'
import { Status } from '@mcloud/ui/kit/badge'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Field, FormActions, FormGrid, Select, TextInput } from '@mcloud/ui/kit/form'
import { Notice } from '@mcloud/ui/kit/notice'
import { Panel } from '@mcloud/ui/kit/panel'
import { Spinner } from '@mcloud/ui/kit/skeleton'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { dnsStatusView, formatDay, httpsStatusView, sourceLabel } from '@/lib/server-agent/agent-logic'
import type { AgentContainer, AgentDomain, FirewallRule } from '@/lib/server-agent/types'
import { addDomain, addFirewallRule, checkDomain, removeDomain, removeFirewallRule } from './actions'
import { usePanelRunner } from './use-panel-runner'

type Removal = { kind: 'domain'; id: string } | { kind: 'rule'; id: string; label: string }

export default function NetworkView({
    orgSlug,
    uuid,
    canManage,
    ip,
    domains,
    containers,
    rules,
    show,
    sample = false,
}: {
    orgSlug: string
    uuid: string
    canManage: boolean
    ip: string | null
    domains: AgentDomain[]
    containers: AgentContainer[]
    rules: FirewallRule[]
    /** The Domains page and the Firewall page each show their half. */
    show: 'domains' | 'firewall'
    /** Sample data: everything is shown, nothing can be changed. */
    sample?: boolean
}) {
    const { busyKey, error, setError, run } = usePanelRunner()
    const firstTarget = containers[0]
    const [domainForm, setDomainForm] = useState({ domain: '', container: firstTarget?.name ?? '', port: String(firstTarget?.ports[0]?.container ?? '') })
    const [ruleForm, setRuleForm] = useState({ port: '', protocol: 'tcp', scope: 'anywhere', addresses: '' })
    const [removal, setRemoval] = useState<Removal | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const busy = busyKey !== null
    const off = busy || sample

    function chooseContainer(name: string) {
        const c = containers.find((x) => x.name === name)
        setDomainForm({ ...domainForm, container: name, port: String(c?.ports[0]?.container ?? domainForm.port) })
    }

    async function submitDomain(e: React.FormEvent) {
        e.preventDefault()
        if (sample) return
        setMessage(null)
        const r = await run('add-domain', () => addDomain(orgSlug, uuid, domainForm))
        if (r.ok) {
            setMessage(`${domainForm.domain.trim().toLowerCase()} is added. Create the DNS record below, then press Check.`)
            setDomainForm({ ...domainForm, domain: '' })
        }
    }

    async function submitRule(e: React.FormEvent) {
        e.preventDefault()
        if (sample) return
        setMessage(null)
        const source = ruleForm.scope === 'anywhere' ? 'anywhere' : ruleForm.addresses
        const r = await run('add-rule', () => addFirewallRule(orgSlug, uuid, { port: ruleForm.port, protocol: ruleForm.protocol, source }))
        if (r.ok) setRuleForm({ port: '', protocol: 'tcp', scope: 'anywhere', addresses: '' })
    }

    async function confirmRemoval() {
        if (!removal) return
        const r = await run(`remove:${removal.id}`, () =>
            removal.kind === 'domain' ? removeDomain(orgSlug, uuid, removal.id) : removeFirewallRule(orgSlug, uuid, removal.id),
        )
        setRemoval(null)
        if (r.ok) setMessage(removal.kind === 'domain' ? `Removed ${removal.id}.` : 'Rule removed.')
    }

    const waiting = domains.filter((d) => d.dns.status !== 'ok')

    return (
        <div className="space-y-6">
            {error && <Notice tone="error">{error}</Notice>}
            {message && !error && <Notice tone="info">{message}</Notice>}

            {show === 'domains' && (
                <>
            <Panel title="Domains" description="Visitors who open a domain are sent to one of your apps. HTTPS is set up for you." flush>
                {domains.length === 0 ? (
                    <EmptyState icon="language" title="No domains yet" description={canManage ? 'Add one below to put an app on its own address.' : 'An owner or admin can add a domain.'} />
                ) : (
                    <Table busy={busy}>
                        <thead>
                            <tr>
                                <Th>Domain</Th>
                                <Th>Sends visitors to</Th>
                                <Th>DNS</Th>
                                <Th>HTTPS</Th>
                                {canManage && <Th align="right">Actions</Th>}
                            </tr>
                        </thead>
                        <tbody>
                            {domains.map((d) => {
                                const dns = dnsStatusView(d.dns.status)
                                const https = httpsStatusView(d.https.status)
                                return (
                                    <Tr key={d.domain}>
                                        <Td><span className="font-medium">{d.domain}</span></Td>
                                        <Td label="Sends to" muted><span className="font-mono text-[13px]">{d.target.container}:{d.target.port}</span></Td>
                                        <Td label="DNS"><Status tone={dns.tone}>{dns.label}</Status></Td>
                                        <Td label="HTTPS">
                                            <Status tone={https.tone}>{https.label}</Status>
                                            {d.https.status === 'active' && d.https.expiresAt && (
                                                <span className="block text-[12px] text-muted-foreground">Renews by {formatDay(d.https.expiresAt)}</span>
                                            )}
                                            {d.https.status === 'failed' && d.https.error && (
                                                <span className="block max-w-xs text-[12px] text-muted-foreground max-md:max-w-none">{d.https.error}</span>
                                            )}
                                        </Td>
                                        {canManage && (
                                            <Td align="right">
                                                <div className="flex flex-wrap justify-end gap-1.5 max-md:justify-start max-md:pt-1">
                                                    <Button size="sm" onClick={() => run(`check:${d.domain}`, () => checkDomain(orgSlug, uuid, d.domain))} disabled={off}>
                                                        {busyKey === `check:${d.domain}` && <Spinner size={12} />}Check
                                                    </Button>
                                                    <Button size="sm" variant="danger" onClick={() => setRemoval({ kind: 'domain', id: d.domain })} disabled={off}>Remove</Button>
                                                </div>
                                            </Td>
                                        )}
                                    </Tr>
                                )
                            })}
                        </tbody>
                    </Table>
                )}
            </Panel>

            {canManage && (
                <form onSubmit={submitDomain}>
                    <Panel
                        title="Add a domain"
                        footer={
                            <FormActions>
                                <Button type="submit" variant="primary" disabled={off || !domainForm.domain.trim() || !domainForm.container}>
                                    {busyKey === 'add-domain' && <Spinner size={13} />}
                                    Add domain
                                </Button>
                            </FormActions>
                        }
                    >
                        {containers.length === 0 ? (
                            <p className="text-[14px] text-muted-foreground">Run an app first. A domain needs something to send visitors to.</p>
                        ) : (
                            <div className="space-y-4">
                                <FormGrid columns={3}>
                                    <Field label="Domain name" hint="For example shop.example.co.ke">
                                        <TextInput value={domainForm.domain} onChange={(e) => setDomainForm({ ...domainForm, domain: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                                    </Field>
                                    <Field label="Send visitors to">
                                        <Select value={domainForm.container} onChange={(e) => chooseContainer(e.target.value)}>
                                            {containers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                                        </Select>
                                    </Field>
                                    <Field label="Port">
                                        <TextInput inputMode="numeric" value={domainForm.port} onChange={(e) => setDomainForm({ ...domainForm, port: e.target.value })} />
                                    </Field>
                                </FormGrid>
                                {ip && (
                                    <div className="rounded-md bg-muted/40 p-3 text-[13px] text-muted-foreground">
                                        <p className="font-medium text-foreground">Then add this record where you manage the domain</p>
                                        <p className="mt-1">
                                            Create an <span className="font-mono text-foreground">A</span> record for the domain that points to{' '}
                                            <span className="font-mono text-foreground">{ip}</span>. We check again every few minutes, and switch on HTTPS once it points here.
                                        </p>
                                        {waiting.length > 0 && <p className="mt-1">Waiting on DNS now: {waiting.map((d) => d.domain).join(', ')}.</p>}
                                    </div>
                                )}
                            </div>
                        )}
                    </Panel>
                </form>
            )}

                </>
            )}

            {show === 'firewall' && (
                <>
            <Panel title="Firewall" description="Only the ports listed here are open to the internet. Everything else is blocked." flush>
                <Table busy={busy}>
                    <thead>
                        <tr>
                            <Th>Port</Th>
                            <Th>For</Th>
                            <Th>Open to</Th>
                            {canManage && <Th align="right">Actions</Th>}
                        </tr>
                    </thead>
                    <tbody>
                        {rules.map((r) => (
                            <Tr key={r.id}>
                                <Td><span className="font-mono text-[13px]">{r.port}/{r.protocol}</span></Td>
                                <Td label="For">{r.label ?? '—'}</Td>
                                <Td label="Open to" muted>{sourceLabel(r.source)}</Td>
                                {canManage && (
                                    <Td align="right">
                                        {r.locked ? (
                                            <span className="text-[13px] text-muted-foreground">Managed for you</span>
                                        ) : (
                                            <Button size="sm" variant="danger" onClick={() => setRemoval({ kind: 'rule', id: r.id, label: `${r.port}/${r.protocol}` })} disabled={off}>Remove</Button>
                                        )}
                                    </Td>
                                )}
                            </Tr>
                        ))}
                    </tbody>
                </Table>
            </Panel>

            {canManage && (
                <form onSubmit={submitRule}>
                    <Panel
                        title="Open a port"
                        description="Useful for a database or another service that is not a website."
                        footer={
                            <FormActions>
                                <Button type="submit" variant="primary" disabled={off || !ruleForm.port.trim()}>
                                    {busyKey === 'add-rule' && <Spinner size={13} />}
                                    Add rule
                                </Button>
                            </FormActions>
                        }
                    >
                        <FormGrid columns={3}>
                            <Field label="Port">
                                <TextInput inputMode="numeric" value={ruleForm.port} onChange={(e) => setRuleForm({ ...ruleForm, port: e.target.value })} />
                            </Field>
                            <Field label="Protocol">
                                <Select value={ruleForm.protocol} onChange={(e) => setRuleForm({ ...ruleForm, protocol: e.target.value })}>
                                    <option value="tcp">TCP</option>
                                    <option value="udp">UDP</option>
                                </Select>
                            </Field>
                            <Field label="Open to">
                                <Select value={ruleForm.scope} onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value })}>
                                    <option value="anywhere">Anywhere</option>
                                    <option value="only">Only these addresses</option>
                                </Select>
                            </Field>
                            {ruleForm.scope === 'only' && (
                                <Field label="Addresses" hint="An IPv4 address or a range, such as 203.0.113.7 or 41.80.0.0/16." className="sm:col-span-3">
                                    <TextInput value={ruleForm.addresses} onChange={(e) => setRuleForm({ ...ruleForm, addresses: e.target.value })} className="font-mono" spellCheck={false} />
                                </Field>
                            )}
                        </FormGrid>
                    </Panel>
                </form>
            )}

                </>
            )}

            {canManage && (
                <ConfirmDialog
                    open={removal !== null}
                    title={removal?.kind === 'domain' ? `Remove ${removal.id}?` : `Close port ${removal?.kind === 'rule' ? removal.label : ''}?`}
                    description={
                        removal?.kind === 'domain'
                            ? 'Visitors will no longer reach your app at this address. The app itself keeps running.'
                            : 'Connections to this port will be blocked. If it is the port you use to reach the server, you may lock yourself out.'
                    }
                    confirmLabel={removal?.kind === 'domain' ? 'Remove domain' : 'Close port'}
                    busy={busyKey?.startsWith('remove:')}
                    onConfirm={confirmRemoval}
                    onCancel={() => { setRemoval(null); setError(null) }}
                />
            )}
        </div>
    )
}
