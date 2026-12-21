// tools/cron-worker/src/schedule-logic.ts
// Which jobs are due on a tick, and where each one lives. Pure. The Worker ticks every 5 minutes; a job
// runs on the ticks whose minute is a multiple of its interval, so one trigger serves every job.

export type Job = { name: string; path: string; everyMinutes: number }

export const JOBS: readonly Job[] = [
  // Finishes deletes, attaches interrupted creates, marks vanished servers gone, refreshes cached state.
  { name: 'reconcile', path: '/api/cron/servers/reconcile', everyMinutes: 5 },
  // Charges running servers for the minutes since their last window (claims each window first).
  { name: 'bill', path: '/api/cron/servers/bill', everyMinutes: 10 },
]

/** The names in the JOBS variable ("reconcile,bill"); unknown names are dropped. */
export function enabledJobs(list: string | undefined): Job[] {
  const want = new Set((list ?? '').split(',').map((s) => s.trim()).filter(Boolean))
  return JOBS.filter((j) => want.has(j.name))
}

/** The enabled jobs due on the tick scheduled for this time (minute of the hour, UTC). */
export function jobsDue(scheduledTime: number, jobs: readonly Job[]): Job[] {
  const minute = new Date(scheduledTime).getUTCMinutes()
  return jobs.filter((j) => minute % j.everyMinutes === 0)
}

/** The job's URL on the platform: an origin and an absolute path, never a path the origin can redirect. */
export function jobUrl(origin: string, job: Job): string {
  return new URL(job.path, origin.endsWith('/') ? origin : `${origin}/`).toString()
}
