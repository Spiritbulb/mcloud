// tools/cron-worker/src/worker.ts
// Calls the platform's background jobs on a schedule: one trigger every 5 minutes, and each job runs on
// the ticks its interval matches (schedule-logic.ts). The platform does the work; this only knocks.
// A failed call is logged and the tick is reported failed; the job's next tick is the retry, and every
// job is safe to run again (billing claims each window before charging it).
import { enabledJobs, jobsDue, jobUrl } from './schedule-logic'

export type Env = { PLATFORM_ORIGIN: string; JOBS: string; SERVERS_CRON_SECRET: string }

/** Under the routes' own 120 s limit, so a stuck call ends before the next tick. */
const CALL_TIMEOUT_MS = 110_000

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const due = jobsDue(controller.scheduledTime, enabledJobs(env.JOBS))
    const results = await Promise.all(
      due.map(async (job) => {
        try {
          const res = await fetch(jobUrl(env.PLATFORM_ORIGIN, job), {
            method: 'POST',
            headers: { authorization: `Bearer ${env.SERVERS_CRON_SECRET}` },
            redirect: 'manual',
            signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          })
          const body = (await res.text()).slice(0, 2000)
          console.log(`[cron] ${job.name} ${res.status} ${body}`)
          return res.ok
        } catch (e) {
          console.error(`[cron] ${job.name} failed`, e instanceof Error ? e.message : e)
          return false
        }
      }),
    )
    if (results.includes(false)) throw new Error('a cron job failed; see the log above')
  },
} satisfies ExportedHandler<Env>
