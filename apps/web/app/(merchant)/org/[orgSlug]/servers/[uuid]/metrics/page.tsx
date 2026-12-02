// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/metrics/page.tsx
// How the server has been doing over time. Sample data until the agent keeps history (panel-gate.ts).
import { notFound } from 'next/navigation'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Stat, StatStrip } from '@mcloud/ui/kit/stat-strip'
import { Tabs } from '@mcloud/ui/kit/tabs'
import { loadServerPanel } from '@/lib/server-panel-page'
import { formatRate, METRIC_RANGES, sampleMetrics, type MetricPoint, type MetricRange } from '@/lib/server-samples'
import SampleNotice from '../sample-notice'
import MetricChart from './metric-chart'

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

export default async function ServerMetricsPage({
    params,
    searchParams,
}: {
    params: Promise<{ orgSlug: string; uuid: string }>
    searchParams: Promise<{ range?: string }>
}) {
    const { orgSlug, uuid } = await params
    const { range: asked } = await searchParams
    const { server, sources, basePath, now } = await loadServerPanel(orgSlug, uuid)
    if (!sources.metrics) notFound()
    if (!server) return null // the layout is already showing why

    const range: MetricRange = asked && asked in METRIC_RANGES ? (asked as MetricRange) : '24h'
    const points = sampleMetrics(uuid, now, range)
    const series = (key: keyof Omit<MetricPoint, 'at'>) => points.map((p) => ({ at: p.at, value: p[key] }))
    const last = points.at(-1)!
    const timeFormat = range === '7d' ? 'day' : 'time'

    return (
        <div className="space-y-6">
            <PageHeader title="Metrics" description="How hard the server is working, and how much traffic it serves." />
            {sources.metrics === 'sample' && <SampleNotice what="Metrics history" />}

            <Tabs
                label="Time range"
                value={range}
                items={(Object.keys(METRIC_RANGES) as MetricRange[]).map((r) => ({ id: r, label: METRIC_RANGES[r].label, href: `${basePath}/metrics?range=${r}` }))}
            />

            <StatStrip className="grid-cols-2 lg:grid-cols-4">
                <Stat label="CPU now" value={`${Math.round(last.cpu)}%`} hint={`${Math.round(avg(points.map((p) => p.cpu)))}% on average`} />
                <Stat label="Memory now" value={`${Math.round(last.memory)}%`} hint={`peak ${Math.round(Math.max(...points.map((p) => p.memory)))}%`} />
                <Stat label="Disk used" value={`${Math.round(last.disk)}%`} hint={`${Math.round(points[0].disk)}% at the start of the range`} />
                <Stat label="Traffic out now" value={formatRate(last.netOut)} hint={`peak ${formatRate(Math.max(...points.map((p) => p.netOut)))}`} />
            </StatStrip>

            <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="CPU" description="Share of all cores in use.">
                    <MetricChart title="CPU" points={series('cpu')} unit="percent" timeFormat={timeFormat} />
                </Panel>
                <Panel title="Memory" description="Share of memory in use, without disk cache.">
                    <MetricChart title="Memory" points={series('memory')} unit="percent" timeFormat={timeFormat} />
                </Panel>
                <Panel title="Traffic out" description="Data sent to visitors and other servers.">
                    <MetricChart title="Traffic out" points={series('netOut')} unit="rate" timeFormat={timeFormat} />
                </Panel>
                <Panel title="Traffic in" description="Data received.">
                    <MetricChart title="Traffic in" points={series('netIn')} unit="rate" timeFormat={timeFormat} />
                </Panel>
            </div>
        </div>
    )
}
