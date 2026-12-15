import { PageHeader } from "@mcloud/ui/kit/page-header"
import { Panel } from "@mcloud/ui/kit/panel"
import { biggestDrop, formatShare, type FunnelStep } from "./funnel-logic"

export default function FunnelView({ steps, days, capped }: { steps: FunnelStep[]; days: number; capped: boolean }) {
    const created = steps.find((s) => s.id === "store")?.count ?? 0
    const drop = biggestDrop(steps)

    return (
        <div className="mx-auto w-full max-w-page space-y-6">
            <PageHeader
                title="Store funnel"
                description={`How far stores created in the last ${days} days got, from the start page to a paid plan`}
            />

            {drop && (
                <p className="text-[14px] text-foreground">
                    Most stores stop before <span className="font-medium">{drop.label.toLowerCase()}</span>:{" "}
                    <span className="tabular-nums">{(drop.lostFromPrevious ?? 0).toLocaleString()}</span> of them.
                </p>
            )}

            <Panel title={`Last ${days} days`} description="Steps 3 to 7 are shares of the stores created; a store can skip a step." flush>
                <ol className="divide-y divide-border">
                    {steps.map((s, i) => (
                        <li key={s.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-6">
                            <div className="min-w-0 sm:w-72">
                                <p className="text-[14px] font-medium text-foreground">
                                    <span className="text-muted-foreground tabular-nums">{i + 1}.</span> {s.label}
                                </p>
                                <p className="text-[13px] text-muted-foreground">{s.detail}</p>
                            </div>
                            <div className="flex flex-1 items-center gap-3">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                                    <div
                                        className="h-full rounded-full bg-[rgb(var(--brand))]"
                                        style={{ width: barWidth(s, created) }}
                                    />
                                </div>
                                <p className="w-28 text-right text-[14px] tabular-nums text-foreground">
                                    {s.count === null ? (
                                        <span className="text-muted-foreground">Not tracked yet</span>
                                    ) : (
                                        <>
                                            {s.count.toLocaleString()}
                                            {s.shareOfStores !== null && (
                                                <span className="text-muted-foreground"> · {formatShare(s.shareOfStores)}</span>
                                            )}
                                        </>
                                    )}
                                </p>
                            </div>
                        </li>
                    ))}
                </ol>
            </Panel>

            {steps[0]?.count === null && (
                <p className="text-[13px] text-muted-foreground">
                    Start page visits are recorded once migrations/20261215_start_page_visits.sql is applied.
                </p>
            )}
            {capped && (
                <p className="text-[13px] text-muted-foreground">Showing the newest 1,000 stores only; counts are understated.</p>
            )}
        </div>
    )
}

/** Steps 1 and 2 fill the bar; later steps are a share of the stores created. */
function barWidth(s: FunnelStep, created: number): string {
    if (s.count === null) return "0%"
    if (s.shareOfStores !== null) return `${Math.round(s.shareOfStores * 100)}%`
    return created > 0 || s.count > 0 ? "100%" : "0%"
}
