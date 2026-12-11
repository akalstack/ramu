import {
  PULL_REQUEST_FILTERS,
  pullRequestGroupOf,
  pullRequestRepoDisplay,
  pullRequestReviewFollowUp,
  pullRequestStageWord,
  reviewedByYou,
  type MergedPullRequestRow,
  type PullRequestFilter,
  type PullRequestRow,
} from '@ramu/shared/pullRequests'

/** The access notices hidden on this phone, kept with its other small preferences. */
export const HIDDEN_ACCESS_KEY = 'pull-requests-hidden-access'

/** Saved list customization (sort, grouping, hide drafts, row details) kept on this phone. */
export const PULL_REQUEST_PREFS_KEY = 'pull-requests-list-prefs'

export const pullRequestRepoLabel = pullRequestRepoDisplay

/** The hidden notices' keys from their saved draft; an unreadable one hides none. */
export function hiddenAccess(saved: string | undefined): string[] {
  try {
    const parsed = JSON.parse(saved || '[]') as unknown
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

/** Hosts whose rows are what this phone last read: kept here, but out of reach now. */
export const offlineHosts = (kept: string[], online: string[]) => kept.filter((id) => !online.includes(id))

/** The stage already says when checks are failing or running; a checks mark is added only when it is about something else. */
export const checksAside = (row: Pick<MergedPullRequestRow, 'stage' | 'pr'>) =>
  row.stage !== 'checks-failing' &&
  row.stage !== 'checks-pending' &&
  (row.pr.checks === 'failure' || row.pr.checks === 'pending')

/** A diff's line count as a row shows it: whole below ten thousand, then in thousands (42k), as the desktop's list does. */
export const diffCount = (lines: number) => (lines < 10_000 ? String(lines) : `${Math.round(lines / 1000)}k`)

/** The phone's filter chips: All open first, since it lists every open one grouped by whose move it is. */
export const PHONE_PULL_REQUEST_FILTERS: PullRequestFilter[] = [
  'open',
  ...PULL_REQUEST_FILTERS.filter((filter) => filter !== 'open'),
]

/**
 * The coloured stage word ending a row's title line just before its time, matching the desktop's `StageWord`:
 * amber, red or green while the next step is yours, muted while it waits on others, accent for merged, and
 * `running` while checks run or an agent works.
 */
export function pullRequestRowStage(row: Pick<PullRequestRow, 'pr' | 'stage'>): {
  label: string
  values?: Record<string, string | number>
  tone: 'ok' | 'need' | 'bad' | 'text2' | 'accent'
  running: boolean
} {
  const group = pullRequestGroupOf(row)
  const word = pullRequestStageWord(row.stage, {
    reviewed: reviewedByYou(row.pr, row.stage),
    asked: row.pr.group === 'review',
    yours: group === 'review' || group === 'yours',
    followUp: pullRequestReviewFollowUp(row.pr),
  })
  return {
    label: word.label,
    ...(word.values ? { values: word.values } : {}),
    tone: word.tone === 'warn' ? 'need' : word.tone === 'muted' ? 'text2' : word.tone,
    running: word.running,
  }
}
