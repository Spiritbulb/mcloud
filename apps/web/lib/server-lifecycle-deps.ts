// apps/web/lib/server-lifecycle-deps.ts
// The real side effects behind server-lifecycle.ts. Server-only: the UpCloud token and the
// service-role database client. Callers have already authorized the request.
import 'server-only'
import { deleteServerFlow, type DeleteDeps } from './server-lifecycle'
import { removeServerRow, setLifecycle } from './servers-db'
import { deleteServer, getServerState, stopServer } from './upcloud'

export const deleteDeps: DeleteDeps = {
  getVmState: getServerState,
  stopServer: async (uuid) => {
    await stopServer(uuid, true)
  },
  deleteServer,
  markDeleting: (id) => setLifecycle(id, 'deleting'),
  removeRow: removeServerRow,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: Date.now,
}

/** Deletes a server and its row; 'deleting' means the reconciler will finish it. */
export function deleteServerNow(row: { id: string; upcloudUuid: string }, opts?: { waitMs?: number }) {
  return deleteServerFlow(deleteDeps, row, opts)
}
