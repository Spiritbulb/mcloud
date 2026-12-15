"use client"
// The dev preview's working copy of the containers table: pressing an action marks the row the
// same way the real Apps page does (useOptimistic inside a transition), then a fake agent answers
// after ?delay= ms (default 1500). Nothing leaves the browser.
import { useOptimistic, useState, useTransition } from "react"
import { Notice } from "@mcloud/ui/kit/notice"
import { Panel } from "@mcloud/ui/kit/panel"
import ContainersTable from "../../(merchant)/org/[orgSlug]/servers/[uuid]/apps/containers-table"
import { withPending, type PendingAction, type ShownContainer } from "@/lib/server-agent/pending-logic"
import type { ContainerAction } from "@/lib/server-agent/types"

const after: Record<ContainerAction, ShownContainer["state"] | null> = { start: "running", stop: "exited", restart: "running", remove: null }

export default function ServerAppsDemo({ initial, delayMs, title }: { initial: ShownContainer[]; delayMs: number; title: string }) {
    const [containers, setContainers] = useState(initial)
    const [shown, markPending] = useOptimistic<ShownContainer[], PendingAction>(containers, withPending)
    const [busy, startTransition] = useTransition()
    const [message, setMessage] = useState<string | null>(null)

    function act(name: string, action: ContainerAction) {
        setMessage(null)
        startTransition(async () => {
            markPending({ name, action })
            await new Promise((r) => setTimeout(r, delayMs))
            startTransition(() => {
                const next = after[action]
                setContainers((list) => (next ? list.map((c) => (c.name === name ? { ...c, state: next } : c)) : list.filter((c) => c.name !== name)))
                if (!next) setMessage(`Removed ${name}.`)
            })
        })
    }

    return (
        <div className="space-y-6">
            <Notice tone="info">
                {delayMs > 0
                    ? `Sample data. Actions here are answered by a fake agent after ${delayMs} ms.`
                    : "Sample data. Three rows are held in their in-between state: stopping, starting and removing."}
            </Notice>
            {message && <Notice tone="info">{message}</Notice>}
            <Panel title={title} description={`${containers.length} containers, ${containers.filter((c) => c.state === "running").length} running`} flush>
                <ContainersTable
                    containers={shown}
                    canManage
                    busy={busy}
                    onLogs={() => setMessage("Logs open in a dialog on the real page.")}
                    onAction={act}
                    onRemove={(name) => act(name, "remove")}
                />
            </Panel>
        </div>
    )
}
