import type { RamuMethods } from './api'
import { isUnknownMethodError } from './chat/bulkModelChange'
import { CursorPager, type CursorPage, type PageEnd, type PagedHost } from './cursorPager'
import { ISSUE_PAGE_MAX, type IssueList, type IssuePageFilter, type TrackedIssue } from './issues'

/** Issues a host sends first, and how many more an older host is asked for at a time. */
export const ISSUE_LIST_LIMIT = 200

type IssueCall = <M extends 'issues.page' | 'issues.list'>(
  host: string,
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<ReturnType<RamuMethods[M]>>

/** Whether an issue is among those a page would hold. */
export const inIssuePage = (
  issue: Pick<TrackedIssue, 'tracker' | 'projectId'>,
  { tracker, projects, unfiled }: IssuePageFilter,
): boolean =>
  (!tracker || issue.tracker === tracker) &&
  (!projects || (issue.projectId ? projects.includes(issue.projectId) : unfiled === true))

/** A host's list as an app holds it; `away` when it cannot be read further now. */
export interface HeldIssues {
  host: string
  list: IssueList
  away: boolean
}

const LARGER = 'limit:'

/** Where a host without cursors continues: a larger `limit`, below the last issue it sent. */
function largerList(issues: readonly TrackedIssue[], more: boolean | undefined, limit: number): PageEnd | null {
  const last = issues.at(-1)
  return more && last && limit < ISSUE_PAGE_MAX
    ? { at: last.updatedAt, id: last.id, cursor: `${LARGER}${limit + ISSUE_LIST_LIMIT}` }
    : null
}

/**
 * Work → Issues past the first page on every host, for one state and the filters on. The lists themselves stay the
 * app's; this decides what shows of them and reads what comes after.
 */
export class IssuePages {
  private readonly pager: CursorPager<TrackedIssue>
  private readonly filtered = new WeakMap<IssueList, TrackedIssue[]>()

  constructor(
    call: IssueCall,
    /** What a host is asked for, by its own project ids. */
    private readonly filterOf: (host: string) => IssuePageFilter,
  ) {
    this.pager = new CursorPager(
      (issue) => ({ at: issue.updatedAt, id: issue.id }),
      async (host, end, limit): Promise<CursorPage<TrackedIssue>> => {
        const filter = filterOf(host)
        const older = async (size: number) => {
          const list = await call(host, 'issues.list', { state: filter.state, limit: size })
          return {
            items: list.issues.filter((issue) => inIssuePage(issue, filter)),
            next: largerList(list.issues, list.more, size),
          }
        }
        if (end.cursor.startsWith(LARGER)) return older(Number(end.cursor.slice(LARGER.length)))
        try {
          const page = await call(host, 'issues.page', filter, end.cursor, limit)
          return { items: page.issues, next: page.next }
        } catch (error) {
          // The kept list is from a newer Ramu than the host runs now.
          if (!isUnknownMethodError(error)) throw error
          return older(ISSUE_LIST_LIMIT * 2)
        }
      },
    )
  }

  subscribe = (listener: () => void) => this.pager.subscribe(listener)
  state = () => this.pager.state()
  more = () => this.pager.more()

  get loading() {
    return this.pager.loading
  }

  /** Why a host could not be read further, for the line under Load more. */
  get error(): string | null {
    return [...this.pager.failed.values()][0] ?? null
  }

  /** The lists with the issues that show, those read past the first page included. */
  view(lists: readonly HeldIssues[]): { lists: HeldIssues[]; more: boolean } {
    const { items, more } = this.pager.view(lists.map(this.hostOf))
    return {
      lists: lists.map((entry) => ({ ...entry, list: { ...entry.list, issues: items.get(entry.host) ?? [] } })),
      more,
    }
  }

  /** Reads again what Load more had reached, once the lists themselves were refreshed. */
  refresh = (lists: readonly HeldIssues[]) => this.pager.refresh(lists.map(this.hostOf))

  private readonly hostOf = ({ host, list, away }: HeldIssues): PagedHost<TrackedIssue> => {
    let items = this.filtered.get(list)
    if (!items)
      this.filtered.set(list, (items = list.issues.filter((issue) => inIssuePage(issue, this.filterOf(host)))))
    return {
      id: host,
      away,
      items,
      next:
        list.next === undefined
          ? largerList(list.issues, list.more, Math.max(ISSUE_LIST_LIMIT, list.issues.length))
          : list.next,
    }
  }
}

/**
 * What the pages of these hosts are read with, as one value that changes only when they must start from the newest
 * again: a host that joins an unfiltered list does not.
 */
export function issuePagesKey(filters: readonly (readonly [string, IssuePageFilter])[]): string {
  const [first] = filters
  const { state = 'open', tracker } = first?.[1] ?? {}
  return JSON.stringify([{ state, tracker }, filters.filter(([, filter]) => filter.projects)])
}

/** The pages read with a key of `issuePagesKey`. */
export function issuePagesOf(call: IssueCall, key: string): IssuePages {
  const [common, own] = JSON.parse(key) as [IssuePageFilter, [string, IssuePageFilter][]]
  const byHost = new Map(own)
  return new IssuePages(call, (host) => byHost.get(host) ?? common)
}

/**
 * The filter a host is asked with, from the choices on the page. `inIdentity` tells which of its projects show; an
 * issue in no project came from an account, so it shows under every identity but not under one project.
 */
export function issuePageFilter(
  list: Pick<IssueList, 'projects'> | undefined,
  choice: {
    state: IssuePageFilter['state']
    tracker: string
    project: string
    inIdentity: ((projectId: string) => boolean) | null
  },
): IssuePageFilter {
  const { state, tracker, project, inIdentity } = choice
  const narrowed = !!project || !!inIdentity
  return {
    state,
    ...(tracker ? { tracker } : {}),
    ...(narrowed
      ? {
          projects: (list?.projects ?? [])
            .filter(({ id, name }) => (!project || name === project) && (!inIdentity || inIdentity(id)))
            .map(({ id }) => id),
          ...(project ? {} : { unfiled: true }),
        }
      : {}),
  }
}
