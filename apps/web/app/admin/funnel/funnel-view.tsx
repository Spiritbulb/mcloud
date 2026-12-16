import { PageHeader } from "@mcloud/ui/kit/page-header"
import { Panel } from "@mcloud/ui/kit/panel"
import { FunnelChart, type FunnelChartStep } from "@mcloud/ui/kit/funnel-chart"
import { Table, Td, Th, Tr } from "@mcloud/ui/kit/table"
import { biggestDrop, formatShare, type FunnelStep } from "./funnel-logic"

export default function FunnelView({ steps, days, capped }: { steps: FunnelStep[]; days: number; capped: boolean }) {
    const drop = biggestDrop(steps)
    const dropIndex = drop ? steps.findIndex((s) => s.id === drop.id) : -1

    const chartSteps: FunnelChartStep[] = steps.map((s) => ({
        id: s.id,
        shortLabel: s.short,
        label: s.label,
        value: s.count,
        details: [
            ...(s.shareOfStores !== null ? [`${formatShare(s.shareOfStores)} of stores created`] : []),
            ...(s.lostFromPrevious ? [`${s.lostFromPrevious.toLocaleString()} stopped before this step`] : []),
            s.detail,
        ],
    }))

    return (
        <div className="mx-auto w-full max-w-page space-y-6">
            <PageHeader
                title="Store funnel"
                description={`How far stores created in the last ${days} days got, from the start page to a paid plan`}
            />

            <Panel
                title={drop ? `Most stores stop before: ${drop.label.toLowerCase()} (${(drop.lostFromPrevious ?? 0).toLocaleString()})` : `Last ${days} days`}
                description="Step 1 counts people; the rest count new stores. Hover a step for its share and what it measures."
            >
                <div className="pt-4">
                    <FunnelChart
                        steps={chartSteps}
                        label={`Store funnel, last ${days} days: ${steps.map((s) => `${s.label} ${s.count ?? "not tracked"}`).join(", ")}`}
                        highlight={dropIndex >= 0 ? dropIndex : null}
                        highlightLabel={drop ? `\u2212${(drop.lostFromPrevious ?? 0).toLocaleString()}` : undefined}
                    />
                </div>

                <details className="mt-4 border-t border-border pt-3">
                    <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">Show as a table</summary>
                    <div className="mt-3">
                        <Table>
                            <thead>
                                <tr>
                                    <Th>Step</Th>
                                    <Th align="right">Count</Th>
                                    <Th align="right">Of stores created</Th>
                                    <Th align="right">Stopped before</Th>
                                </tr>
                            </thead>
                            <tbody>
                                {steps.map((s, i) => (
                                    <Tr key={s.id}>
                                        <Td>
                                            <span className="font-medium">{i + 1}. {s.label}</span>
                                            <span className="block text-[13px] text-muted-foreground">{s.detail}</span>
                                        </Td>
                                        <Td label="Count" align="right">{s.count === null ? "Not tracked yet" : s.count.toLocaleString()}</Td>
                                        <Td label="Of stores created" align="right">{formatShare(s.shareOfStores)}</Td>
                                        <Td label="Stopped before" align="right">{s.lostFromPrevious === null ? "–" : s.lostFromPrevious.toLocaleString()}</Td>
                                    </Tr>
                                ))}
                            </tbody>
                        </Table>
                    </div>
                </details>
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
