// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/sample-notice.tsx
// Heads every section that runs on sample data (panel-gate.ts), so nobody mistakes it for their server.
import { Notice } from '@mcloud/ui/kit/notice'

export default function SampleNotice({ what }: { what: string }) {
    return (
        <Notice tone="warning">
            <span className="font-medium">Sample data.</span> {what} isn&apos;t connected to this server yet, so this screen shows
            example data and nothing on it can be changed.
        </Notice>
    )
}
