import {
  PULL_REQUEST_FILTERS,
  PULL_REQUEST_STAGE_LABEL,
  PULL_REQUEST_STAGE_TONE,
  reviewedByYou,
  type MergedPullRequestRow,
  type PullRequestFilter,
  type PullRequestRow,
} from '@ramu/shared/pullRequests'

/** The access notices hidden on this phone, kept with its other small preferences. */
export const HIDDEN_ACCESS_KEY = 'pull-requests-hidden-access'

export const pullRequestRepoLabel = (repo: { projectName: string; repoName: string }) =>
  repo.projectName === repo.repoName ? repo.repoName : `${repo.projectName} / ${repo.repoName}`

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

/** Whose move an open pull request waits on, as All open groups it: reviews asked of you, yours, then the rest. */
export const PULL_REQUEST_SECTIONS = ['review', 'mine', 'others'] as const
export type PullRequestSection = (typeof PULL_REQUEST_SECTIONS)[number]

/** English copy keys, translated where they are drawn. */
export const PULL_REQUEST_SECTION_LABEL: Readonly<Record<PullRequestSection, string>> = {
  review: 'Needs your review',
  mine: 'Yours',
  others: 'Waiting on others',
}

export const pullRequestSectionOf = (row: Pick<PullRequestRow, 'pr'>): PullRequestSection =>
  row.pr.group === 'review' ? 'review' : row.pr.group === 'mine' ? 'mine' : 'others'

/** Rows split into their sections, in the list's own order within each; empty sections are left out. */
export function pullRequestSections<T extends Pick<PullRequestRow, 'pr'>>(
  rows: readonly T[],
): { section: PullRequestSection; rows: T[] }[] {
  return PULL_REQUEST_SECTIONS.map((section) => ({
    section,
    rows: rows.filter((row) => pullRequestSectionOf(row) === section),
  })).filter((entry) => entry.rows.length)
}

/**
 * The coloured word a row's second line starts with: a review asked of you that you have not given yet says so in
 * amber; otherwise the stage, in its own colour.
 */
export function pullRequestRowWord(row: Pick<PullRequestRow, 'pr' | 'stage'>): {
  word: string
  tone: 'ok' | 'need' | 'bad' | 'text2' | 'accent'
} {
  const reviewed = reviewedByYou(row.pr, row.stage)
  if (row.pr.state === 'open' && row.pr.group === 'review' && !reviewed) return { word: 'Review asked', tone: 'need' }
  const tone = PULL_REQUEST_STAGE_TONE[row.stage]
  return {
    word: reviewed ? 'You reviewed' : PULL_REQUEST_STAGE_LABEL[row.stage],
    tone: tone === 'warn' ? 'need' : tone === 'muted' ? 'text2' : tone,
  }
}
