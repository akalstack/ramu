// A CI job that never ran says nothing about the code: no runner picked it up, it sat queued past any sensible wait,
// or the host cancelled it. Deliver retries such a run by itself and shows it as waiting on the host, not as failed.

/** One CI job as the Git host reports it, in the same shape for every host. */
export interface CiJob {
  name: string
  status: 'queued' | 'running' | 'completed'
  /** Lowercase, as the host says it: `success`, `failure`, `cancelled`, `startup_failure`, `timed_out`…; null while running. */
  conclusion: string | null
  /** A runner took it, or one of its steps began. */
  started: boolean
  /** When it was queued, for how long it has waited. */
  queuedAt: number | null
  /** The host's reason, such as an annotation or GitLab's `failure_reason`. */
  message?: string
}

export type StallReason = 'no-runner' | 'queued' | 'system'

/** The host's own words for a job no runner ran: GitHub's annotations, GitLab's failure reasons and Azure's issues. */
const HOST_TROUBLE =
  /not acquired by runner|no agent found in pool|could not find any agent|lost communication with the agent|lost communication with the server|runner has received a shutdown signal|no runner|could not find any runner|runner_system_failure|runner_unsupported|scheduler_failure|stuck_or_timeout_failure|data_integrity_failure|api_failure|internal server error|service unavailable/i

/** How long a job may wait in the host's queue before Deliver calls it an outage rather than a busy queue. */
export const CI_QUEUE_LIMIT = 15 * 60_000

/** Why `job` says nothing about the code, or null when it ran (or is running) for real. */
export function stallOf(job: CiJob, now: number, queueLimit = CI_QUEUE_LIMIT): StallReason | null {
  if (job.status === 'queued') return job.queuedAt !== null && now - job.queuedAt > queueLimit ? 'queued' : null
  if (job.status !== 'completed' || job.conclusion === 'success' || job.conclusion === 'skipped') return null
  if (job.message && HOST_TROUBLE.test(job.message)) return 'no-runner'
  if (job.conclusion === 'startup_failure') return 'system'
  if (
    !job.started &&
    (job.conclusion === 'failure' || job.conclusion === 'cancelled' || job.conclusion === 'timed_out')
  )
    return 'no-runner'
  return null
}

/** A job that failed on its own work: a runner ran it and it did not pass. */
const realFailure = (job: CiJob, now: number) =>
  job.status === 'completed' &&
  !stallOf(job, now) &&
  job.conclusion !== null &&
  !['success', 'skipped', 'neutral', 'cancelled'].includes(job.conclusion)

/**
 * Whether a run's trouble is the host's: some job stalled and none failed on its own work. A real failure next to a
 * stalled job is still a failure the thread must hear about.
 */
export function ciOutage(
  jobs: readonly CiJob[],
  now: number,
  queueLimit = CI_QUEUE_LIMIT,
): { reason: StallReason; jobs: string[] } | null {
  if (jobs.some((job) => realFailure(job, now))) return null
  const stalled = jobs.flatMap((job) => {
    const reason = stallOf(job, now, queueLimit)
    return reason ? [{ job: job.name, reason }] : []
  })
  if (!stalled.length) return null
  return { reason: stalled[0]!.reason, jobs: stalled.map((entry) => entry.job) }
}

/** Times Deliver retries a run the host never ran before it keeps the threads in line and tries again later. */
export const OUTAGE_RETRIES = 3

/** How long to wait before retry `attempt` (1-based): 1, 2, then 4 minutes, at most 10. */
export const outageBackoff = (attempt: number) => Math.min(10 * 60_000, 60_000 * 2 ** Math.max(0, attempt - 1))

/** What to do about a run that may be stalled: nothing, retry it after `wait`, or give up for now. */
export type OutageStep = { kind: 'none' } | { kind: 'retry'; wait: number; attempt: number } | { kind: 'give-up' }

export function outageStep(outage: ReturnType<typeof ciOutage>, retried: number): OutageStep {
  if (!outage) return { kind: 'none' }
  if (retried >= OUTAGE_RETRIES) return { kind: 'give-up' }
  return { kind: 'retry', wait: outageBackoff(retried + 1), attempt: retried + 1 }
}
