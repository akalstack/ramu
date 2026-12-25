import {
  DEFAULT_PULL_REQUEST_LIST_PREFS,
  PULL_REQUEST_FILTERS,
  PULL_REQUEST_GROUPINGS,
  PULL_REQUEST_SORTS,
  type PullRequestFilter,
  type PullRequestGrouping,
  type PullRequestSort,
} from './pullRequests'

/**
 * A named way of looking at the Pull requests list: its filter, repository, search, sort, grouping and whether drafts
 * show. Kept on the host, so the desktop and the phone signed in to it pick from the same views.
 */
export interface PullRequestSavedView {
  id: string
  name: string
  /** `closed` lists merged and closed ones; the others narrow the open ones. */
  filter: PullRequestFilter
  /** A repository (`pullRequestRepoKey`), `service:<id>` for one service, or empty for all. */
  repo: string
  search: string
  sort: PullRequestSort
  grouping: PullRequestGrouping
  hideDrafts: boolean
}

/** The part of a view the list shows: everything but its name and id. */
export type PullRequestViewState = Omit<PullRequestSavedView, 'id' | 'name'>

export const MAX_PULL_REQUEST_VIEWS = 30
export const MAX_VIEW_NAME = 60

/** A view's name as kept: one line, trimmed and bounded. */
export const viewName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, MAX_VIEW_NAME)

/**
 * The views read back from storage or from a host, dropping any that are not views and filling fields an older one
 * lacks. A filter this version does not have, such as an older one's `needs-you`, reads as All open.
 */
export function parsePullRequestViews(raw: unknown): PullRequestSavedView[] {
  if (!Array.isArray(raw)) return []
  return raw
    .flatMap((entry): PullRequestSavedView[] => {
      if (!entry || typeof entry !== 'object') return []
      const view = entry as Record<string, unknown>
      const name = typeof view.name === 'string' ? viewName(view.name) : ''
      if (typeof view.id !== 'string' || !view.id || !name) return []
      return [
        {
          id: view.id,
          name,
          filter: PULL_REQUEST_FILTERS.includes(view.filter as PullRequestFilter)
            ? (view.filter as PullRequestFilter)
            : 'open',
          repo: typeof view.repo === 'string' ? view.repo.slice(0, 500) : '',
          search: typeof view.search === 'string' ? view.search.slice(0, 200) : '',
          sort: PULL_REQUEST_SORTS.includes(view.sort as PullRequestSort)
            ? (view.sort as PullRequestSort)
            : DEFAULT_PULL_REQUEST_LIST_PREFS.sort,
          grouping: PULL_REQUEST_GROUPINGS.includes(view.grouping as PullRequestGrouping)
            ? (view.grouping as PullRequestGrouping)
            : DEFAULT_PULL_REQUEST_LIST_PREFS.grouping,
          hideDrafts: view.hideDrafts === true,
        },
      ]
    })
    .slice(0, MAX_PULL_REQUEST_VIEWS)
}

/**
 * Saves a view: one with the same id is replaced in place (a rename or an update), else it is added at the end. Names
 * are unique regardless of case, so saving under a name already in use replaces that view.
 */
export function savePullRequestView(
  views: readonly PullRequestSavedView[],
  view: PullRequestSavedView,
): PullRequestSavedView[] {
  const named = { ...view, name: viewName(view.name) }
  if (!named.name) throw new Error('Name the view.')
  const sameName = (entry: PullRequestSavedView) => entry.name.toLowerCase() === named.name.toLowerCase()
  const at = views.findIndex((entry) => entry.id === named.id)
  const rest = views.filter((entry) => entry.id === named.id || !sameName(entry))
  if (at >= 0) return rest.map((entry) => (entry.id === named.id ? named : entry))
  if (rest.length >= MAX_PULL_REQUEST_VIEWS) throw new Error(`Keep at most ${MAX_PULL_REQUEST_VIEWS} views.`)
  return [...rest, named]
}

export const deletePullRequestView = (views: readonly PullRequestSavedView[], id: string) =>
  views.filter((entry) => entry.id !== id)

/** The saved view the list shows now, when one matches it exactly; the search is compared without outer spaces. */
export function activePullRequestView(
  views: readonly PullRequestSavedView[],
  state: PullRequestViewState,
): PullRequestSavedView | null {
  return (
    views.find(
      (view) =>
        view.filter === state.filter &&
        view.repo === state.repo &&
        view.search.trim() === state.search.trim() &&
        view.sort === state.sort &&
        view.grouping === state.grouping &&
        view.hideDrafts === state.hideDrafts,
    ) ?? null
  )
}
