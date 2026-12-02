// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/network/page.tsx
// The old "Domains and network" tab, now split into Domains and Firewall. Kept so old links land somewhere.
import { redirect } from 'next/navigation'

export default async function ServerNetworkPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    redirect(`/org/${orgSlug}/servers/${uuid}/domains`)
}
