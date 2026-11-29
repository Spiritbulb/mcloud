"use client"

import { useState, useTransition } from "react"
import { PageHeader } from "@mcloud/ui/kit/page-header"
import { Panel } from "@mcloud/ui/kit/panel"
import { Button } from "@mcloud/ui/kit/button"
import { Notice } from "@mcloud/ui/kit/notice"
import { Field, TextArea, TextInput } from "@mcloud/ui/kit/form"
import { sendReachPromotion, sendReachTest, type PromoResult } from "./actions"
import { MESSAGE_MAX, TITLE_MAX } from "./promo-logic"

export default function PromotionsClient({
    recipients,
    self,
}: {
    recipients: number
    self: { hasToken: boolean; optedOut: boolean }
}) {
    const [title, setTitle] = useState("")
    const [message, setMessage] = useState("")
    const [confirming, setConfirming] = useState(false)
    const [result, setResult] = useState<PromoResult | null>(null)
    const [pending, start] = useTransition()

    const filled = title.trim().length > 0 && message.trim().length > 0
    const run = (fn: () => Promise<PromoResult>) => start(async () => {
        setConfirming(false)
        setResult(await fn())
    })

    return (
        <div className="mx-auto w-full max-w-page space-y-6">
            <PageHeader
                title="Reach promotions"
                description="Send news or an offer to Reach users. This is the only sanctioned way: it skips people who turned off News and offers."
            />

            <Panel title="Message">
                <div className="space-y-4">
                    <Field label="Title" hint={`${title.length}/${TITLE_MAX}`}>
                        <TextInput value={title} maxLength={TITLE_MAX} onChange={(e) => { setTitle(e.target.value); setConfirming(false) }} disabled={pending} />
                    </Field>
                    <Field label="Message" hint={`${message.length}/${MESSAGE_MAX}`}>
                        <TextArea value={message} rows={4} maxLength={MESSAGE_MAX} onChange={(e) => { setMessage(e.target.value); setConfirming(false) }} disabled={pending} />
                    </Field>
                </div>
            </Panel>

            <Panel title={`${recipients} ${recipients === 1 ? "person" : "people"} will receive it`} description="Distinct users with a Reach device, minus anyone who opted out of News and offers.">
                <div className="space-y-4">
                    {!self.hasToken && <Notice>You have no Reach device registered, so a test to yourself cannot be delivered.</Notice>}
                    {self.hasToken && self.optedOut && <Notice>You turned off News and offers in Reach, so a test to yourself will be skipped.</Notice>}

                    <div className="flex flex-wrap items-center gap-3">
                        <Button size="sm" onClick={() => run(() => sendReachTest(title, message))} disabled={pending || !filled}>
                            Send test to me
                        </Button>
                        {!confirming ? (
                            <Button variant="primary" size="sm" onClick={() => setConfirming(true)} disabled={pending || !filled || recipients === 0}>
                                Send to everyone
                            </Button>
                        ) : (
                            <>
                                <span className="text-[14px] text-foreground">
                                    Send to {recipients} {recipients === 1 ? "person" : "people"}? This cannot be undone.
                                </span>
                                <Button variant="primary" size="sm" onClick={() => run(() => sendReachPromotion(title, message))} disabled={pending}>
                                    {pending ? "Sending…" : "Yes, send"}
                                </Button>
                                <Button size="sm" onClick={() => setConfirming(false)} disabled={pending}>Cancel</Button>
                            </>
                        )}
                    </div>
                </div>
            </Panel>

            {result && (
                <div role="status">
                    <Notice tone={result.ok ? undefined : "error"}>{result.ok ? result.message : result.error}</Notice>
                </div>
            )}
        </div>
    )
}
