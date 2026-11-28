// apps/web/lib/server-panel-access.ts
// Who may see and change one server. Every panel page and every panel server action goes through
// this: a session alone is not authorization (the database client ignores RLS). The check is
// session -> member of the org -> the server belongs to that org. Changing things needs owner or admin,
// matching /api/org/[orgSlug]/servers.
import { createClient } from '@mcloud/db/server'
import { getOrgRole, listOrgServerUuids } from './servers-db'

export type PanelContext = {
  org: { id: string; name: string; slug: string }
  role: string
  canManage: boolean
}

export function canManageServers(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

/** Null when the org or server does not exist, or the person is not in the org. Callers answer 404 for all three. */
export async function loadPanelContext(orgSlug: string, serverUuid: string, userId: string): Promise<PanelContext | null> {
  const supabase = await createClient()
  const { data: org } = await supabase.from('orgs').select('id, name, slug').eq('slug', orgSlug).single()
  if (!org) return null
  const role = await getOrgRole(org.id, userId)
  if (!role) return null
  const uuids = await listOrgServerUuids(org.id)
  if (!uuids.includes(serverUuid)) return null
  return { org, role, canManage: canManageServers(role) }
}
