// apps/web/lib/cloud-servers.ts
// Whether this deployment lets people create new UpCloud (cloud) servers. Off unless
// MCLOUD_CLOUD_SERVERS is "on": for now mcloud manages servers people already run (own servers), so
// the Create server button, the new-server page and POST /api/org/:org/servers are closed. Cloud
// servers that already exist still list, open and can be deleted, so nobody loses sight of one that
// is still billed. Turn it back on by setting MCLOUD_CLOUD_SERVERS=on. Pure.

export function cloudServersEnabled(value: string | undefined = process.env.MCLOUD_CLOUD_SERVERS): boolean {
    return value?.trim().toLowerCase() === 'on'
}

/** Shown when someone reaches a closed cloud-server path. No dashes (house copy rule). */
export const CLOUD_SERVERS_PAUSED = 'New cloud servers are paused for now. Add a server you already run instead.'
