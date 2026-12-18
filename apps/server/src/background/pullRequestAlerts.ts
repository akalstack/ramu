import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { PullRequestList, PullRequestSummary } from '@ramu/shared/types'
import { outsideRepository } from '@ramu/shared/pullRequests'
import { pullRequestSilencedBy } from '@ramu/shared/pullRequestAttention'
import type { PullRequestAttentionStore } from './pullRequestAttention'

const KEY = 'pull-request-alerts'
/** Alerts remembered once raised, so one cleared is not raised again on the next look; the oldest go first. */
const REMEMBERED = 500

type Alert = Pick<NeedsYouNotice, 'id' | 'title' | 'body' | 'url'> & { kind: 'review' }

/**
 * What needs the person on one pull request, one alert per event: a review of this commit is asked of them. A new push
 * is a new event.
 */
export function pullRequestAlert(pr: PullRequestSummary): Alert | null {
  if (pr.state !== 'open') return null
  const head = pr.headCommit ?? ''
  const title = `#${pr.number} ${pr.title}`
  if (pr.group === 'review' && !pr.draft && !pr.viewerReview?.current)
    return { id: `review:${pr.url}:${head}`, kind: 'review', title, body: 'Review requested from you', url: pr.url }
  return null
}

interface Saved {
  /** Repositories looked at before; the first look only learns what is already so. */
  repos: string[]
  raised: string[]
  /** Raised alerts per repository that may still stand, so one that no longer does is cleared. */
  open: Record<string, string[]>
}

export interface PullRequestAlertsHost {
  /** What the count remembers: a pull request opened or muted, or stale, or outside, raises no alert. Optional for tests. */
  attention?: Pick<PullRequestAttentionStore, 'read' | 'isMuted'>
  now?: () => number
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Lists the alert in the app; this alone tells nobody. */
  raise(notice: NeedsYouNotice): void
  /** Tells the person, wherever they are, once. */
  notify(alert: { id: string; kind: 'review'; body: string }): void
  /** The alert no longer stands (the review was given), wherever it is shown. */
  clear(id: string): void
}

/**
 * Watches the pull request lists the host already reads, with no model call, for what needs the person: a review
 * waiting on them.
 */
export class PullRequestAlerts {
  constructor(private readonly host: PullRequestAlertsHost) {}

  observe(repoId: string, list: PullRequestList): void {
    if (list.availability !== 'ready') return
    const saved = this.host.getState<Saved>(KEY, { repos: [], raised: [], open: {} })
    const first = !saved.repos.includes(repoId)
    // The alerts follow the count's own rules, so a pull request that no longer counts keeps no notice.
    const attention = this.host.attention?.read()
    const muted = !!this.host.attention?.isMuted(repoId)
    const outside = !!outsideRepository(repoId)
    const ctx = {
      now: this.host.now?.() ?? Date.now(),
      seen: attention?.seen,
      viewers: list.viewer ? [list.viewer] : [],
    }
    const alerts = list.pullRequests.flatMap((pr) =>
      pullRequestSilencedBy(pr, { outside, muted }, ctx) ? [] : (pullRequestAlert(pr) ?? []),
    )
    const now = new Set(alerts.map((alert) => alert.id))
    for (const id of saved.open[repoId] ?? []) if (!now.has(id)) this.host.clear(id)
    const raised = new Set(saved.raised)
    for (const alert of alerts) {
      if (raised.has(alert.id)) continue
      raised.add(alert.id)
      if (first) continue
      // A repository checked out here is recorded for compatibility; one read from outside has no checkout.
      this.host.raise({
        ...alert,
        ...(outsideRepository(repoId) ? {} : { repoId }),
        taskId: '',
        sessionId: '',
        at: Date.now(),
      })
      // Push text stays generic: titles are the person's own words and would pass through the push service.
      this.host.notify({
        id: alert.id,
        kind: alert.kind,
        body: 'A review is waiting on you.',
      })
    }
    this.host.setState(KEY, {
      repos: first ? [...saved.repos, repoId] : saved.repos,
      raised: [...raised].slice(-REMEMBERED),
      open: { ...saved.open, [repoId]: [...now] },
    } satisfies Saved)
  }
}
