import { PULL_REQUEST_FILTERS, pullRequestRepoDisplay, type PullRequestFilter } from '@ramu/shared/pullRequests'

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

/** A diff's line count as a row shows it: whole below ten thousand, then in thousands (42k), as the desktop's list does. */
export const diffCount = (lines: number) => (lines < 10_000 ? String(lines) : `${Math.round(lines / 1000)}k`)

/** The phone's filter chips: All open first, since it lists every open one grouped by whose move it is. */
export const PHONE_PULL_REQUEST_FILTERS: PullRequestFilter[] = [
  'open',
  ...PULL_REQUEST_FILTERS.filter((filter) => filter !== 'open'),
]
