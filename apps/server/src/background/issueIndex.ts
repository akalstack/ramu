import { eachLimited, limiter } from '../eachLimited'
import { FollowedReads, PartialRead } from './partialRead'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CLOSED_ISSUE_WORDS,
  ISSUE_EXCERPT_CHARS,
  ISSUE_PAGE_DEFAULT,
  ISSUE_PAGE_MAX,
  ISSUE_SEARCH_LIMIT,
  boundedIssueDetail,
  filterIssues,
  issueBrief,
  issueStateOf,
  issueSubject,
  mentionsIssue,
  type IssueDetail,
  type IssueFilter,
  type IssueList,
  type IssuePage,
  type IssuePageFilter,
  type IssueListPart,
  type IssueState,
  type IssueThreadLink,
  type IssueToLink,
  type IssueTracker,
  type TrackedIssue,
} from '@ramu/shared/issues'
import {
  NO_PROJECT,
  type IssueLink,
  type PullRequestSummary,
  type Task,
  type TaskPullRequest,
} from '@ramu/shared/types'
import type { BuiltInTracker } from '@ramu/shared/builtInConnectors'
import { isInAppChat } from '@ramu/shared/chat/conversations'
import type { Workspace } from '../workspace/workspace'
import type { ConnectorIssueRow } from '../connectors/service'
import type { TrackerSearch } from '../connectors/trackers'
import type { ForgeTrackerRead } from '../workspace/forge/trackerIssues'
import { ForgeError, forgeRemoteOf, issueDetails, serviceOf } from '../workspace/forge'
import {
  githubInvolvedIssues,
  githubIssueByNumber,
  githubIssueDetail,
  githubRepositoryIssues,
  githubSearchIssues,
} from '../workspace/forge/trackerIssues'
import { gitlabIssueDetail, gitlabProjectOf, listTrackerIssues, searchTrackerIssues } from '../workspace/forge/gitlab'
import { subjectKey } from './threads'
import { startCursor, type ListCursor, type ListState } from '@ramu/shared/listPages'
import { byPlace, type PageEnd, type Place } from '@ramu/shared/cursorPager'
import { readCursor, writeCursor } from '../paging'

/** How long a read of every tracker answers the list before the trackers are asked again. */
const FRESH = 60_000
/** Repositories read at once on each service; each read is a CLI or API call. */
const READS = 4
/** Issues kept from one read of every tracker, so the answer stays bounded however many trackers there are. */
const MAX_ISSUES = 1_000
/** Repositories one GitHub search names, which keeps its query within what GitHub takes. */
const SEARCH_REPOSITORIES = 8
/** Searches kept, and issues only a search found that can still start a thread. */
const KEPT_SEARCHES = 30
const KEPT_FOUND = 500

type ForgeTracker = 'github' | 'gitlab'
const FORGE_NAMES: Record<ForgeTracker, string> = { github: 'GitHub', gitlab: 'GitLab' }

/** Where issues come from. Tests give fakes; the host reads its forges and connectors. */
export interface IssueSources {
  /** The tracker a project repository's issues are read from, or null when it is not on one Ramu reads issues from. */
  service(root: string): Promise<ForgeTracker | null>
  /**
   * The repository's open issues from `cursor` (the first page without one) and the account they were read as; null
   * when the service is not signed in here.
   */
  repository(
    root: string,
    service: ForgeTracker,
    cursor?: ListCursor,
  ): Promise<(ForgeTrackerRead & { name: string | null; origin?: string }) | null>
  /**
   * Open issues anywhere on the service that involve the account a checkout signs in with (on GitLab, assigned to it),
   * from `cursor` when given.
   */
  involved(root: string, service: ForgeTracker, cursor?: ListCursor): Promise<ForgeTrackerRead | null>
  /** Ramu's built-in Jira and Linear connectors that are signed in. */
  connectors(): { id: string; label: string; tracker: BuiltInTracker }[]
  /** The page of a connector's issues at `cursor`, whose state it lists. */
  connectorIssues(id: string, cursor: ListCursor): Promise<ConnectorPage>
  connectorSearch(id: string, search: TrackerSearch, limit: number): Promise<ConnectorIssueRow[]>
  /** GitHub's search in these `owner/repo` repositories, or with null anywhere the checkout's account is involved. */
  githubSearch(
    root: string,
    repositories: readonly string[] | null,
    query: string,
    state: IssueState | 'all',
  ): Promise<ForgeTrackerRead | null>
  githubIssue(root: string, number: number): Promise<ForgeTrackerRead | null>
  /** GitLab's search of the checkout's project, with `mine` also of what is assigned to the account. */
  gitlabSearch(root: string, query: string, state: IssueState | 'all', mine: boolean): Promise<ForgeTrackerRead | null>
  /** One issue in full, of any repository on the service the checkout signs in to; null when it is not signed in. */
  forgeDetail(root: string, service: ForgeTracker, repository: string, number: number): Promise<IssueDetail | null>
  /** One of a signed-in connector's issues in full. */
  connectorDetail(tracker: string, key: string): Promise<IssueDetail>
}

interface ConnectorPage {
  issues: ConnectorIssueRow[]
  cursor: ListCursor | null
}

/** What the index needs of the pull request index: the pull requests it already knows and each thread's own. */
export interface IssuePullRequests {
  known(): { repoId: string; pr: PullRequestSummary }[]
  linksOf(task: Task): TaskPullRequest[]
}

/** An issue as read, before threads and pull requests are linked to it. */
type ReadIssue = Omit<TrackedIssue, 'threads' | 'pullRequests'>

/** A project repository an index read issues from, which a search asks again. */
interface SearchedRepository {
  service: ForgeTracker
  root: string
  /** `owner/repo` on GitHub, the project path on GitLab. */
  name: string | null
  /** The server and account it is read with: repositories sharing both are searched together. */
  account: string
  projectId: string
  repoId: string
}

/** A tracker's list read past its first page, and where it continues. */
type Continuation = { cursor: ListCursor } & (
  | { kind: 'repository'; root: string; service: ForgeTracker; projectId: string; repoId: string }
  | { kind: 'involved'; root: string; service: ForgeTracker }
  | { kind: 'connector'; id: string; tracker: BuiltInTracker; label: string }
)

const trackerOf = (continuation: Continuation) =>
  continuation.kind === 'connector' ? continuation.tracker : continuation.service

/** Whether a list may still hold issues a filter keeps. A project's forge issues are all in its repositories' lists. */
const mayHold = (list: Continuation, filter: Pick<IssueFilter, 'state' | 'tracker'> & Partial<IssuePageFilter>) =>
  ((filter.state ?? 'open') === 'all' || list.cursor.state === (filter.state ?? 'open')) &&
  (!filter.tracker || trackerOf(list) === filter.tracker) &&
  (!filter.projects ||
    list.kind === 'connector' ||
    (list.kind === 'repository' ? filter.projects.includes(list.projectId) : filter.unfiled === true))

interface Snapshot {
  /** Names the read in a cursor, so a page continues from what it holds. */
  id: string
  at: number
  /** Whether finished issues were asked for, which built-in trackers read only then. */
  closed: boolean
  trackers: IssueTracker[]
  issues: ReadIssue[]
  errors: IssueList['errors']
  /** Lists with more issues than read, which Load more reads on from. */
  continuations: Continuation[]
  /** Pages read past the first, which the next read of every tracker reads again. */
  depth: number
  /** Each project repository's `owner/repo` (lowercase), so issues read elsewhere find their project. */
  homes: Map<string, { projectId: string; repoId: string }>
  repositories: SearchedRepository[]
  /** Trackers still being read, on a snapshot shown before all have answered. */
  reading?: IssueTracker[]
}

/** One read of every tracker: the whole of it, and what it has so far. */
interface RunningRead {
  /** Whether it reads finished issues too. */
  closed: boolean
  done: Promise<Snapshot>
  parts: PartialRead<Snapshot>
}

interface SearchRead {
  issues: ReadIssue[]
  errors: IssueList['errors']
  capped: string[]
}

/** Pages one list asks to read on at most, so a request for many issues cannot hold the host for long. */
const DEEPEN_ROUNDS = 5
/** Reads kept for the lists that page through them; one dropped is read again from the place a cursor names. */
const KEPT_WALKS = 8

const placeOf = (issue: ReadIssue): Place => ({ at: issue.updatedAt, id: issue.id })

const issueKey = (taskId: string) => `issue:${taskId}`
const trackerIssueKey = (taskId: string) => `tracker-issue:${taskId}`

/** A built-in tracker's issue a thread was started from, for linking its pull request there. */
export interface TrackerIssueLink {
  /** `jira` or `linear`. */
  tracker: string
  /** The tracker's name as Work → Issues shows it, for the approval card. */
  name?: string
  key: string
  url: string
}

/** The tracker issue a thread was started from (Jira or Linear), or null. */
export function trackerIssueOf(workspace: Pick<Workspace, 'getAppState'>, taskId: string): TrackerIssueLink | null {
  return workspace.getAppState<TrackerIssueLink | null>(trackerIssueKey(taskId), null)
}

/** The host's own sources: GitHub and GitLab through the forge sign-ins, and the installed connectors. */
export function hostIssueSources(
  connectors: {
    issueSources(): { id: string; label: string; tracker: BuiltInTracker }[]
    trackerIssues(name: BuiltInTracker, cursor: ListCursor): Promise<ConnectorPage>
    searchTrackerIssues(name: BuiltInTracker, search: TrackerSearch, limit: number): Promise<ConnectorIssueRow[]>
    trackerIssue(name: BuiltInTracker, key: string): Promise<IssueDetail>
  } | null,
): IssueSources {
  const signedIn = (id: string) => {
    const tracker = connectors?.issueSources().find((source) => source.id === id || source.tracker === id)?.tracker
    if (!connectors || !tracker) throw new Error(`${id} is not signed in on this host.`)
    return { connectors, tracker }
  }
  return {
    service: async (root) => {
      const service = await serviceOf(root)
      return service === 'github' || service === 'gitlab' ? service : null
    },
    repository: async (root, service, cursor) => {
      try {
        if (service === 'gitlab') {
          const project = await gitlabProjectOf(root)
          return { ...(await listTrackerIssues(root, cursor)), name: project?.path ?? null, origin: project?.origin }
        }
        const remote = await forgeRemoteOf(root)
        const read = await githubRepositoryIssues(root, cursor)
        return read && { ...read, name: remote ? `${remote.owner}/${remote.repo}` : null, origin: remote?.origin }
      } catch (error) {
        // No remote or no sign-in means this repository has no tracker here, not that reading failed.
        if (error instanceof ForgeError && error.availability) return null
        throw error
      }
    },
    involved: (root, service, cursor) => {
      if (service === 'github') return githubInvolvedIssues(root, cursor)
      const read = listTrackerIssues(root, cursor, { assigned: true })
      // A server that refuses the first page still lists its projects' issues.
      return cursor ? read : read.catch(() => null)
    },
    connectors: () => connectors?.issueSources() ?? [],
    githubSearch: githubSearchIssues,
    githubIssue: githubIssueByNumber,
    gitlabSearch: searchTrackerIssues,
    forgeDetail: (root, service, repository, number) =>
      service === 'gitlab' ? gitlabIssueDetail(root, repository, number) : githubIssueDetail(root, repository, number),
    connectorDetail: async (id, key) => {
      const { connectors, tracker } = signedIn(id)
      return connectors.trackerIssue(tracker, key)
    },
    connectorIssues: async (id, cursor) => {
      const { connectors, tracker } = signedIn(id)
      return connectors.trackerIssues(tracker, cursor)
    },
    connectorSearch: async (id, search, limit) => {
      const { connectors, tracker } = signedIn(id)
      return connectors.searchTrackerIssues(tracker, search, limit)
    },
  }
}

/** The most threads a list names for issues it does not hold itself. */
const LINKED_WORK = 200

const threadLink = (task: Pick<Task, 'id' | 'title' | 'projectId' | 'channel'>): IssueThreadLink => ({
  taskId: task.id,
  title: task.title,
  ...(isInAppChat(task) ? { project: true as const } : {}),
})

const excerpt = (text: string) =>
  text.length > ISSUE_EXCERPT_CHARS ? `${text.slice(0, ISSUE_EXCERPT_CHARS).trimEnd()}…` : text.trim()

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const unlinked = (issue: ReadIssue): TrackedIssue => ({ ...issue, threads: [], pullRequests: [] })

/** Adds an issue; one read twice (a repository's own list and a search) keeps what either read knew of it. */
function mergeIssue(issues: Map<string, ReadIssue>, issue: ReadIssue): void {
  const previous = issues.get(issue.id)
  if (!previous) {
    issues.set(issue.id, issue)
    return
  }
  issues.set(issue.id, {
    ...previous,
    assignedToMe: previous.assignedToMe || issue.assignedToMe,
    projectId: previous.projectId ?? issue.projectId,
    repoId: previous.repoId ?? issue.repoId,
  })
}

/**
 * A repository by its service, server and path, so two services' `team/app` stay apart. A remote that names its server
 * by an SSH alias says no server, and counts for its service.
 */
const homeKey = (service: ForgeTracker, origin: string | null | undefined, name: string) =>
  `${service} ${origin?.includes('.') ? origin.replace(/:\d+$/, '') : '*'} ${name}`.toLowerCase()

/** A forge read's issues, each in the project of its repository: `own`'s when read from it, else by name. */
function forgeIssues(
  read: ForgeTrackerRead,
  service: ForgeTracker,
  homes: ReadonlyMap<string, { projectId: string; repoId: string }>,
  own: { projectId: string; repoId: string } | null,
): ReadIssue[] {
  const me = read.viewer?.toLowerCase()
  return read.issues.map((issue) => {
    const home =
      homes.get(homeKey(service, new URL(issue.url).hostname, issue.repository)) ??
      homes.get(homeKey(service, null, issue.repository))
    const mine = own !== null && home?.repoId === own.repoId
    return {
      id: issue.url,
      tracker: service,
      key: `${issue.repository}#${issue.number}`,
      title: issue.title,
      url: issue.url,
      state: issue.state,
      status: issue.status,
      assignedToMe: !!me && issue.assignees.some((name) => name.toLowerCase() === me),
      projectId: mine ? own.projectId : (home?.projectId ?? null),
      repoId: mine ? own.repoId : (home?.repoId ?? null),
      number: issue.number,
      updatedAt: issue.updatedAt,
      excerpt: excerpt(issue.body),
    }
  })
}

type Project = ReturnType<Workspace['listProjects']>[number]

/** A built-in tracker's row as an issue, in the project its own project or team is named after. */
function connectorIssue(row: ConnectorIssueRow, tracker: string, projects: readonly Project[]): ReadIssue {
  const projectNamed = (name: string) => {
    const wanted = name.trim().toLowerCase()
    if (!wanted) return null
    return (
      projects.find(
        (project) =>
          project.name.toLowerCase() === wanted || project.aliases?.some((alias) => alias.toLowerCase() === wanted),
      )?.id ?? null
    )
  }
  return {
    id: row.url,
    tracker,
    key: row.key,
    title: row.title,
    url: row.url,
    state: row.state ?? issueStateOf(row.status, row.closed ?? CLOSED_ISSUE_WORDS),
    status: row.status,
    assignedToMe: row.assignedToMe,
    projectId: [row.project, ...(row.projectAliases ?? [])].reduce<string | null>(
      (found, name) => found ?? projectNamed(name),
      null,
    ),
    repoId: null,
    number: null,
    updatedAt: row.updatedAt,
    excerpt: excerpt(row.body),
  }
}

const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size))

/**
 * Work → Issues: issues from every tracker connected to this host in one list, read without a model and kept for a
 * minute. Each issue carries the threads and pull requests linked to it, worked out on every list from the host's
 * threads and the pull requests it already knows.
 */
export class IssueIndex {
  private snapshot: Snapshot | null = null
  private reading: RunningRead | null = null
  private readonly followed = new FollowedReads<Snapshot>()
  /** The checkout each GitHub or GitLab account was last read through, so its search starts beside the repositories. */
  private readonly accountRoots = new Map<string, { service: ForgeTracker; root: string }>()

  constructor(
    private readonly workspace: Workspace,
    private readonly sources: IssueSources,
    private readonly pullRequests: IssuePullRequests | null,
  ) {}

  async list(filter: IssueFilter, force = false): Promise<IssueList> {
    let snapshot = await this.current(force, filter.state === 'closed' || filter.state === 'all')
    const limit = Math.min(ISSUE_PAGE_MAX, Math.max(1, filter.limit ?? ISSUE_PAGE_DEFAULT))
    const wanted = ((filter.page ?? 0) + 1) * limit
    const matching = (from: Snapshot) => filterIssues(from.issues.map(unlinked), { ...filter, page: 0, limit: 1 }).total
    // Load more asks for more issues than were read: the lists that continue are read on until they cover the page.
    for (let round = 0; round < DEEPEN_ROUNDS && matching(snapshot) < wanted; round++) {
      const lists = this.continuing(snapshot, filter)
      if (!lists.length) break
      const deeper = await this.deepen(snapshot, lists)
      if (deeper === snapshot) break
      snapshot = deeper
    }
    return this.answer(snapshot, filter)
  }

  /** The lists a larger page reads on; none once the read holds as many issues as one list can ask for. */
  private continuing(snapshot: Snapshot, filter: IssueFilter): Continuation[] {
    return snapshot.issues.length >= MAX_ISSUES ? [] : snapshot.continuations.filter((list) => mayHold(list, filter))
  }

  /** Reads being paged through, by the id their cursors name. A page waits for the one before, and shares what it read. */
  private readonly walks = new Map<string, Promise<Snapshot>>()

  /**
   * The issues after `cursor`, newest change first over every tracker: a list that may hold a newer one than the last
   * row is read on first, each by its own cursor, so nothing is left out or given twice and there is no last page but
   * the end.
   */
  async page(filter: IssuePageFilter, cursor: string, limit: number): Promise<IssuePage> {
    const [id, at, url] = readCursor(cursor, 3) as [string, string, string]
    const after: Place = { at: Number(at), id: url }
    if (!Number.isFinite(after.at)) throw new Error('This list changed; load it again.')
    const before =
      this.walks.get(id) ??
      // A read no longer held (the host restarted) starts at the place itself.
      this.read(filter.state !== 'open', 0, () => {}, after.at).then((read) => ({ ...read, id }))
    let failure: unknown
    const walk = before.then(async (start) => {
      let snapshot = start
      for (let round = 0; round < DEEPEN_ROUNDS; round++) {
        const { blocking } = this.walked(snapshot, filter, after, limit)
        if (!blocking.length) break
        const errors = snapshot.errors.length
        snapshot = await this.readOn(snapshot, blocking)
        if (snapshot.errors.length > errors) {
          failure = new Error(snapshot.errors.at(-1)!.message)
          snapshot = { ...snapshot, errors: snapshot.errors.slice(0, errors) }
          break
        }
      }
      return snapshot
    })
    this.keepWalk(id, walk)
    const snapshot = await walk.catch((error: unknown) => {
      if (this.walks.get(id) === walk) this.walks.delete(id)
      throw error
    })
    const { rows, next } = this.walked(snapshot, filter, after, limit)
    if (failure && !rows.length) throw failure
    const linked = this.linker()
    return { issues: rows.map(unlinked).map(linked), next }
  }

  private keepWalk(id: string, walk: Promise<Snapshot>) {
    this.walks.delete(id)
    this.walks.set(id, walk)
    if (this.walks.size > KEPT_WALKS) this.walks.delete(this.walks.keys().next().value!)
  }

  /**
   * Up to `limit` issues of `snapshot` after a place, down to where every list has been read, and where they continue.
   * `blocking` are the lists to read before there are `limit`: those that may hold a newer one than the last of them.
   */
  private walked(
    snapshot: Snapshot,
    filter: IssuePageFilter,
    after: Place | null,
    limit: number,
  ): { rows: ReadIssue[]; next: PageEnd | null; blocking: Continuation[] } {
    const held = snapshot.issues
      .filter(
        (issue) =>
          (filter.state === 'all' || issue.state === filter.state) &&
          (!filter.tracker || issue.tracker === filter.tracker) &&
          (!filter.projects ||
            (issue.projectId ? filter.projects.includes(issue.projectId) : filter.unfiled === true)) &&
          (!after || byPlace(placeOf(issue), after) > 0),
      )
      .sort((a, b) => byPlace(placeOf(a), placeOf(b)))
    const lists = snapshot.continuations.filter((list) => mayHold(list, filter))
    // A list may hold more issues changed at the very moment it stopped at.
    const edge = Math.max(-Infinity, ...lists.map((list) => list.cursor.before))
    const ready = held.filter((issue) => issue.updatedAt > edge)
    const rows = ready.slice(0, limit)
    const last = rows.at(-1)
    const target = held[limit - 1]
    const place =
      ready.length > limit || (rows.length === limit && lists.length)
        ? placeOf(last!)
        : lists.length
          ? { at: Math.min(edge, after?.at ?? Infinity), id: after?.at === edge ? after.id : '' }
          : null
    return {
      rows,
      next: place && { ...place, cursor: writeCursor([snapshot.id, place.at, place.id]) },
      blocking: rows.length < limit ? lists.filter((list) => !target || list.cursor.before >= target.updatedAt) : [],
    }
  }

  /**
   * The same list as it arrives: each part is the list so far, naming the trackers still being read, so a slow one
   * holds up no other. `after` is the `next` of the part before.
   */
  async listPart(filter: IssueFilter, force: boolean, after: string | null): Promise<IssueListPart> {
    // A part from before a restart starts over; the person asked for no new refresh.
    const followed = after === null ? null : this.followed.find(after)
    const read =
      followed?.read ?? this.begin(force && after === null, filter.state === 'closed' || filter.state === 'all')?.parts
    if (read) {
      const { entries, next } = await read.part(followed?.revision ?? 0)
      if (next && entries[0]) return { list: this.answer(entries[0], filter), next }
    }
    return { list: await this.list(filter), next: null }
  }

  private answer(snapshot: Snapshot, filter: IssueFilter): IssueList {
    const limit = Math.min(ISSUE_PAGE_MAX, Math.max(1, filter.limit ?? ISSUE_PAGE_DEFAULT))
    const { issues, total } = filterIssues(snapshot.issues.map(unlinked), filter)
    const linked = this.linker()
    if (!snapshot.reading && !this.walks.has(snapshot.id)) this.keepWalk(snapshot.id, Promise.resolve(snapshot))
    const full =
      snapshot.issues.length < MAX_ISSUES
        ? []
        : snapshot.continuations.flatMap(
            (list) => snapshot.trackers.find((tracker) => tracker.id === trackerOf(list))?.name ?? [],
          )
    return {
      linked: this.linkedWork(),
      available: snapshot.trackers.length > 0,
      trackers: snapshot.trackers,
      projects: this.projects(),
      issues: issues.map(linked),
      total,
      errors: snapshot.errors,
      more: total > ((filter.page ?? 0) + 1) * limit || this.continuing(snapshot, filter).length > 0,
      ...(full.length ? { capped: [...new Set(full)] } : {}),
      ...(filter.page || filter.mine || filter.projectId
        ? {}
        : { next: this.walked(snapshot, { ...filter, state: filter.state ?? 'open' }, null, limit).next }),
      ...(snapshot.reading ? { reading: snapshot.reading } : {}),
    }
  }

  private projects(): IssueList['projects'] {
    return this.workspace
      .listProjects()
      .filter((project) => project.id !== NO_PROJECT)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private readonly searches = new Map<string, { at: number; result: Promise<SearchRead> }>()
  /** Issues searches found, so one the list never read can still start a thread. */
  private readonly found = new Map<string, ReadIssue>()

  /**
   * Issues matching `query`, asked of every tracker's own search, so ones past what the list read are found. One
   * answer is kept a minute and shared by lists asking at once; a failed one is asked again.
   */
  async search(query: string, state: IssueState | 'all', force = false): Promise<IssueList> {
    // Any read of the trackers says what to search; an old one is not read again for this.
    const snapshot = this.snapshot ?? (await this.current(false, false))
    const key = `${state}\n${query.toLowerCase()}`
    let entry = this.searches.get(key)
    if (force || !entry || Date.now() - entry.at >= FRESH) {
      const result = this.searchTrackers(snapshot, query, state)
      entry = { at: Date.now(), result }
      this.searches.delete(key)
      this.searches.set(key, entry)
      if (this.searches.size > KEPT_SEARCHES) this.searches.delete(this.searches.keys().next().value!)
      const forget = () => {
        if (this.searches.get(key)?.result === result) this.searches.delete(key)
      }
      result.then((read) => read.errors.length && forget(), forget)
    }
    const read = await entry.result
    const { issues, total } = filterIssues(read.issues.map(unlinked), { state, limit: ISSUE_SEARCH_LIMIT })
    const capped = new Set(read.capped)
    if (total > issues.length) for (const tracker of snapshot.trackers) capped.add(tracker.name)
    return {
      linked: this.linkedWork(),
      available: snapshot.trackers.length > 0,
      trackers: snapshot.trackers,
      projects: this.projects(),
      issues: issues.map(this.linker()),
      total,
      errors: read.errors,
      more: false,
      ...(capped.size ? { capped: [...capped] } : {}),
    }
  }

  private async searchTrackers(snapshot: Snapshot, query: string, state: IssueState | 'all'): Promise<SearchRead> {
    const issues = new Map<string, ReadIssue>()
    const errors: IssueList['errors'] = []
    const capped = new Set<string>()
    const number = /^#?(\d{1,9})$/.exec(query)?.[1]
    const reads: (() => Promise<void>)[] = []
    /** One request of a forge's search; its failure leaves the others' matches. */
    const forge = (
      service: ForgeTracker,
      own: SearchedRepository | null,
      ask: () => Promise<ForgeTrackerRead | null>,
    ) =>
      reads.push(async () => {
        try {
          const read = await ask()
          if (!read) return
          if (read.capped) capped.add(FORGE_NAMES[service])
          for (const issue of forgeIssues(read, service, snapshot.homes, own)) mergeIssue(issues, issue)
        } catch (error) {
          errors.push({ tracker: service, message: message(error) })
        }
      })
    const accounts = new Map<string, SearchedRepository[]>()
    for (const repo of snapshot.repositories) accounts.set(repo.account, [...(accounts.get(repo.account) ?? []), repo])
    for (const repositories of accounts.values()) {
      const [first] = repositories
      if (first!.service === 'gitlab') {
        repositories.forEach((repo, at) =>
          forge('gitlab', repo, () => this.sources.gitlabSearch(repo.root, query, state, at === 0)),
        )
        continue
      }
      const named = repositories.filter((repo) => repo.name)
      for (const group of chunks(named, SEARCH_REPOSITORIES))
        forge('github', null, () =>
          this.sources.githubSearch(
            group[0]!.root,
            group.map((repo) => repo.name!),
            query,
            state,
          ),
        )
      forge('github', null, () => this.sources.githubSearch(first!.root, null, query, state))
      if (number)
        for (const repo of named) forge('github', repo, () => this.sources.githubIssue(repo.root, Number(number)))
    }
    const projects = this.workspace.listProjects().filter((project) => project.id !== NO_PROJECT)
    for (const source of this.sources.connectors())
      reads.push(async () => {
        try {
          const rows = await this.sources.connectorSearch(source.id, { query, state }, ISSUE_SEARCH_LIMIT)
          if (rows.length >= ISSUE_SEARCH_LIMIT) capped.add(source.label)
          for (const row of rows) mergeIssue(issues, connectorIssue(row, source.tracker, projects))
        } catch (error) {
          errors.push({ tracker: source.tracker, message: message(error) })
        }
      })
    await eachLimited(reads, READS, (read) => read())
    for (const issue of issues.values()) {
      this.found.delete(issue.id)
      this.found.set(issue.id, issue)
    }
    for (const id of this.found.keys()) {
      if (this.found.size <= KEPT_FOUND) break
      this.found.delete(id)
    }
    // Repositories failing the same way, such as a refused sign-in, are reported once.
    const distinct = new Map(errors.map((error) => [`${error.tracker}\n${error.message}`, error]))
    return { issues: [...issues.values()], errors: [...distinct.values()], capped: [...capped] }
  }

  private deepening: { from: Snapshot; next: Promise<Snapshot> } | null = null

  /** The snapshot with one more page of `lists`; lists asking at once share one read. */
  private deepen(snapshot: Snapshot, lists: readonly Continuation[]): Promise<Snapshot> {
    if (this.deepening?.from === snapshot) return this.deepening.next
    const next = this.readOn(snapshot, lists).then((deeper) => {
      // A newer read of every tracker replaced this one meanwhile; it already reads to the same depth.
      if (this.snapshot === snapshot) this.snapshot = deeper
      return this.snapshot ?? deeper
    })
    this.deepening = { from: snapshot, next }
    return next.finally(() => {
      if (this.deepening?.next === next) this.deepening = null
    })
  }

  /** `snapshot` with one more page of each of `lists`, which are among those it continues. */
  private async readOn(snapshot: Snapshot, lists: readonly Continuation[]): Promise<Snapshot> {
    if (!lists.length) return snapshot
    const issues = new Map(snapshot.issues.map((issue) => [issue.id, issue]))
    const errors = [...snapshot.errors]
    const reading = new Set(lists)
    const continuations = snapshot.continuations.filter((list) => !reading.has(list))
    const projects = this.workspace.listProjects().filter((project) => project.id !== NO_PROJECT)
    await eachLimited([...lists], READS, async (list) => {
      try {
        let cursor: ListCursor | null | undefined
        if (list.kind === 'connector') {
          const read = await this.sources.connectorIssues(list.id, list.cursor)
          cursor = read.cursor
          for (const row of read.issues) mergeIssue(issues, connectorIssue(row, list.tracker, projects))
        } else {
          const read =
            list.kind === 'repository'
              ? await this.sources.repository(list.root, list.service, list.cursor)
              : await this.sources.involved(list.root, list.service, list.cursor)
          if (!read) return
          cursor = read.cursor
          for (const issue of forgeIssues(read, list.service, snapshot.homes, list.kind === 'repository' ? list : null))
            mergeIssue(issues, issue)
        }
        if (cursor) continuations.push({ ...list, cursor })
      } catch (error) {
        errors.push({ tracker: trackerOf(list), message: message(error) })
        // The list is read on from the same place next time.
        continuations.push(list)
      }
    })
    return { ...snapshot, issues: [...issues.values()], errors, continuations, depth: snapshot.depth + 1 }
  }

  /** One issue by its address, read again when the last read does not have it. */
  async find(id: string): Promise<ReadIssue> {
    const found =
      (await this.current(false, this.snapshot?.closed ?? false)).issues.find((issue) => issue.id === id) ??
      this.found.get(id) ??
      (await this.pagedTo(id)) ??
      (await this.current(true, true)).issues.find((issue) => issue.id === id)
    if (!found) throw new Error('That issue is no longer listed. Refresh the issues and try again.')
    return found
  }

  /** An issue only Load more reached. */
  private async pagedTo(id: string): Promise<ReadIssue | undefined> {
    for (const walk of [...this.walks.values()].reverse()) {
      const found = (await walk.catch(() => null))?.issues.find((issue) => issue.id === id)
      if (found) return found
    }
    return undefined
  }

  /** One issue in full. */
  async detail(id: string): Promise<IssueDetail> {
    return this.readDetail(await this.find(id))
  }

  private async readDetail(issue: ReadIssue): Promise<IssueDetail> {
    if (issue.tracker !== 'github' && issue.tracker !== 'gitlab')
      return boundedIssueDetail(await this.sources.connectorDetail(issue.tracker, issue.key))
    const service = issue.tracker
    const repository = issue.key.slice(0, issue.key.lastIndexOf('#'))
    // Its own checkout first, then one for each account on its server: an issue elsewhere is seen by the account whose
    // search found it.
    const host = new URL(issue.url).host
    const accounts = new Map<string, string>()
    for (const repo of [...(this.snapshot?.repositories ?? [])].sort(
      (a, b) => Number(b.repoId === issue.repoId) - Number(a.repoId === issue.repoId),
    ))
      if (repo.service === service && !accounts.has(repo.account)) accounts.set(repo.account, repo.root)
    let failed: unknown = new Error(`${FORGE_NAMES[service]} is not signed in for ${host} on this host.`)
    for (const root of accounts.values()) {
      try {
        const read = await this.sources.forgeDetail(root, service, repository, issue.number!)
        if (read) return boundedIssueDetail(read)
      } catch (error) {
        failed = error
      }
    }
    throw failed
  }

  /** A thread's first message for an issue; a forge issue's full text and comments are read for it. */
  async brief(id: string): Promise<{ prompt: string; projectId: string | null }> {
    const issue = await this.find(id)
    if (issue.repoId && issue.number !== null) {
      try {
        const details = await issueDetails(this.workspace.getRepository(issue.repoId).root, issue.number)
        return { prompt: details.prompt, projectId: issue.projectId }
      } catch {
        // The listed text still makes a brief when the full issue cannot be read.
      }
    }
    // An issue outside every project, or on Jira or Linear, is read in full the same way it is shown.
    const full = await this.readDetail(issue).catch(() => null)
    return { prompt: issueBrief(issue, full), projectId: issue.projectId }
  }

  /**
   * Links a thread to an issue: its subject becomes the issue's address, so work handed to threads about the same issue
   * continues it, and a forge issue in its project is closed by its pull request.
   */
  async attach(taskId: string, id: string, known?: IssueToLink): Promise<void> {
    this.workspace.getTask(taskId)
    // Linked at once, so its button opens this work even while a slow tracker is read, or when this host never lists it.
    if (known) this.workspace.setAppState(subjectKey(taskId), issueSubject(known))
    const issue = await this.find(id).catch((error: unknown) => {
      if (!known) throw error
      return { ...known, title: '', repoId: null, number: null }
    })
    this.workspace.setAppState(subjectKey(taskId), issueSubject(issue))
    if (issue.repoId && issue.number !== null) {
      const link: IssueLink = { repoId: issue.repoId, number: issue.number, title: issue.title, url: issue.url }
      this.workspace.setAppState(issueKey(taskId), link)
    }
    // A forge issue is closed by its pull request instead; a tracker's gets the pull request's link.
    if (issue.tracker !== 'github' && issue.tracker !== 'gitlab') {
      const name = this.snapshot?.trackers.find((tracker) => tracker.id === issue.tracker)?.name
      const link: TrackerIssueLink = {
        tracker: issue.tracker,
        ...(name ? { name } : {}),
        key: issue.key,
        url: issue.url,
      }
      this.workspace.setAppState(trackerIssueKey(taskId), link)
    }
  }

  /** The issue a thread was started from or is about, as its pull request names it; null when it has none. */
  referenceOf(taskId: string): { key: string; url: string } | null {
    const subject = this.workspace.getAppState<string | null>(subjectKey(taskId), null)
    if (!subject) return null
    const issue = this.snapshot?.issues.find((entry) => entry.url === subject) ?? this.found.get(subject)
    return issue ? { key: issue.key, url: issue.url } : null
  }

  private current(force: boolean, closed: boolean): Promise<Snapshot> {
    return this.begin(force, closed)?.done ?? Promise.resolve(this.snapshot!)
  }

  /** A read of every tracker, joined when one is under way; null when the last one is still fresh. */
  private begin(force: boolean, closed: boolean): RunningRead | null {
    const snapshot = this.snapshot
    if (!force && snapshot && Date.now() - snapshot.at < FRESH && (snapshot.closed || !closed)) return null
    // A read already under way answers too, unless it leaves out the finished issues this one asks for.
    if (this.reading && (!closed || this.reading.closed)) return this.reading
    const parts = new PartialRead<Snapshot>(() => 'issues')
    const done = this.read(closed, snapshot?.depth ?? 0, (partial) => parts.set(partial))
      .then(
        (read) => {
          this.snapshot = read
          parts.finish([read])
          return read
        },
        (error: unknown) => {
          parts.fail(error)
          throw error
        },
      )
      .finally(() => {
        if (this.reading === reading) this.reading = null
      })
    const reading: RunningRead = { closed, done, parts }
    this.reading = reading
    this.followed.add(parts, done)
    return reading
  }

  /**
   * Every tracker's first page, then `depth` more pages of each list that continues, so the issues Load more had
   * reached are read again too. `arrived` is told what there is each time a tracker or repository answers. `from` starts
   * every list at that time instead of its newest issue.
   */
  private async read(
    closed: boolean,
    depth: number,
    arrived: (partial: Snapshot) => void,
    from?: number,
  ): Promise<Snapshot> {
    const id = randomUUID()
    const startOf = (state: ListState): ListCursor => ({ ...startCursor(state), ...(from ? { before: from } : {}) })
    const first = from ? startOf('open') : undefined
    const trackers = new Map<string, IssueTracker>()
    const errors: IssueList['errors'] = []
    const continuations: Continuation[] = []
    const projects = this.workspace.listProjects().filter((project) => project.id !== NO_PROJECT)
    // Each repository's own issues map to its project; issues read elsewhere find their project by repository name.
    const homes = new Map<string, { projectId: string; repoId: string }>()
    const searched: SearchedRepository[] = []
    const reads: { service: ForgeTracker; read: ForgeTrackerRead; own: Continuation | null }[] = []
    const connected: { tracker: string; rows: ConnectorIssueRow[] }[] = []
    /** How many reads each tracker still has under way. */
    const waiting = new Map<string, { tracker: IssueTracker; reads: number }>()
    const forgeTracker = (service: ForgeTracker): IssueTracker => ({
      id: service,
      kind: service,
      name: FORGE_NAMES[service],
    })

    const snapshot = (): Snapshot => {
      const issues = new Map<string, ReadIssue>()
      // A repository's own list comes before the searches, which name its issues again.
      for (const { service, read, own } of [...reads].sort((a, b) => Number(!a.own) - Number(!b.own)))
        for (const issue of forgeIssues(read, service, homes, own?.kind === 'repository' ? own : null))
          mergeIssue(issues, issue)
      for (const { tracker, rows } of connected)
        for (const row of rows) mergeIssue(issues, connectorIssue(row, tracker, projects))
      return {
        id,
        at: Date.now(),
        closed,
        // GitHub and GitLab lead, whichever answered first.
        trackers: [...trackers.values()].sort(
          (a, b) => Number(!(a.id in FORGE_NAMES)) - Number(!(b.id in FORGE_NAMES)),
        ),
        issues: [...issues.values()],
        errors: [...errors],
        continuations: [...continuations],
        depth: 0,
        homes,
        repositories: searched,
      }
    }
    /** One request of a tracker, which tells what there is once it answered. */
    const request = async (tracker: IssueTracker, ask: () => Promise<void>) => {
      const entry = waiting.get(tracker.id) ?? { tracker, reads: 0 }
      waiting.set(tracker.id, entry)
      entry.reads++
      await ask()
      entry.reads--
      const reading = [...waiting.values()].filter((other) => other.reads).map((other) => other.tracker)
      if (reading.length) arrived({ ...snapshot(), reading })
    }

    const searches = new Map<string, Promise<void>>()
    /** Issues anywhere on a service that involve one account, searched once for each. */
    const search = (account: string, service: ForgeTracker, root: string) => {
      if (searches.has(account)) return
      const asked = request(forgeTracker(service), async () => {
        try {
          const read = await this.sources.involved(root, service, first)
          if (!read) return
          reads.push({ service, read, own: null })
          if (read.cursor) continuations.push({ kind: 'involved', root, service, cursor: read.cursor })
        } catch (error) {
          errors.push({ tracker: service, message: message(error) })
        }
      })
      searches.set(account, asked)
    }

    const repositories = projects.flatMap((project) =>
      this.workspace
        .listRepositories(project.id)
        .filter((repo) => existsSync(join(repo.root, '.git')))
        .map((repo) => ({ project, repo })),
    )
    // Jira and Linear need nothing from the repositories, so they are read beside them.
    const states: ListState[] = closed ? ['open', 'closed'] : ['open']
    const connectorReads = this.sources.connectors().map((source) => {
      const tracker: IssueTracker = { id: source.tracker, kind: source.tracker, name: source.label }
      trackers.set(tracker.id, tracker)
      return request(tracker, async () => {
        try {
          // Open and finished issues are separate lists; asked together, they wait on one round trip.
          const pages = await Promise.all(
            states.map((state) => this.sources.connectorIssues(source.id, startOf(state))),
          )
          for (const { issues: rows, cursor } of pages) {
            connected.push({ tracker: tracker.id, rows })
            if (cursor) continuations.push({ kind: 'connector', ...source, cursor })
          }
        } catch (error) {
          errors.push({ tracker: tracker.id, message: message(error) })
        }
      })
    })
    // An account's search needs only a checkout it signs in through, so one known from before does not wait either.
    const roots = new Set(repositories.map(({ repo }) => repo.root))
    for (const [account, { service, root }] of this.accountRoots) if (roots.has(root)) search(account, service, root)
    const gates = { github: limiter(READS), gitlab: limiter(READS) }
    await Promise.all(
      repositories.map(async ({ project, repo }) => {
        const service = await this.sources.service(repo.root).catch(() => null)
        if (!service) return
        await request(forgeTracker(service), async () => {
          try {
            const read = await gates[service](() => this.sources.repository(repo.root, service, first))
            if (!read) return
            trackers.set(service, forgeTracker(service))
            if (read.name)
              homes.set(homeKey(service, read.origin, read.name), { projectId: project.id, repoId: repo.id })
            const account = `${service} ${read.origin ?? ''} ${read.viewer ?? ''}`
            searched.push({
              service,
              root: repo.root,
              name: read.name,
              account,
              projectId: project.id,
              repoId: repo.id,
            })
            const own: Continuation = {
              kind: 'repository',
              root: repo.root,
              service,
              projectId: project.id,
              repoId: repo.id,
              cursor: read.cursor ?? startCursor('open'),
            }
            reads.push({ service, read, own })
            if (read.cursor) continuations.push(own)
            if (read.viewer) {
              // A GitHub remote may name its server by an SSH alias, so its account is known by name alone.
              const searched = service === 'github' ? read.viewer : account
              this.accountRoots.set(searched, { service, root: repo.root })
              search(searched, service, repo.root)
            }
          } catch (error) {
            trackers.set(service, forgeTracker(service))
            errors.push({ tracker: service, message: `${repo.name}: ${message(error)}` })
          }
        })
      }),
    )
    await Promise.all([...searches.values(), ...connectorReads])
    let read = snapshot()
    while (read.depth < depth && read.continuations.length) read = await this.readOn(read, read.continuations)
    return read
  }

  /** The latest work here whose subject is an address, for issues another host lists and this one may not. */
  private linkedWork(): NonNullable<IssueList['linked']> {
    const work = new Map<string, IssueThreadLink[]>()
    let left = LINKED_WORK
    for (const task of this.workspace.listTasks()) {
      if (task.status === 'archived' || !left) continue
      const subject = this.workspace.getAppState<string | null>(subjectKey(task.id), null)
      if (!subject || !/^https?:\/\//.test(subject)) continue
      left--
      work.set(subject, [...(work.get(subject) ?? []), threadLink(task)])
    }
    return [...work].map(([url, threads]) => ({ url, threads }))
  }

  /** Links each issue to the threads about it and to their pull requests and the pull requests that name it. */
  private linker(): (issue: TrackedIssue) => TrackedIssue {
    const tasks = this.workspace
      .listTasks()
      .filter((task) => task.status !== 'archived')
      .map((task) => ({
        task,
        subject: this.workspace.getAppState<string | null>(subjectKey(task.id), null),
        link: this.workspace.getAppState<IssueLink | null>(issueKey(task.id), null),
      }))
    const known = this.pullRequests?.known() ?? []
    return (issue) => {
      const threads = tasks.filter(
        ({ task, subject, link }) =>
          subject === issue.url ||
          link?.url === issue.url ||
          mentionsIssue(task.title, issue, {
            sameRepository: issue.projectId !== null && task.projectId === issue.projectId,
          }),
      )
      const pullRequests = new Map<string, TrackedIssue['pullRequests'][number]>()
      for (const { task } of threads)
        for (const pr of this.pullRequests?.linksOf(task) ?? [])
          pullRequests.set(pr.url, { url: pr.url, number: pr.number, title: pr.title, state: pr.state })
      for (const { repoId, pr } of known) {
        const sameRepository = issue.repoId !== null && repoId === issue.repoId
        if (
          mentionsIssue(pr.title, issue, { sameRepository }) ||
          mentionsIssue(pr.headBranch, issue, { sameRepository })
        )
          pullRequests.set(pr.url, { url: pr.url, number: pr.number, title: pr.title, state: pr.state })
      }
      return {
        ...issue,
        threads: threads.map(({ task }) => threadLink(task)),
        pullRequests: [...pullRequests.values()],
      }
    }
  }
}
