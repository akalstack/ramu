import { eachLimited } from '../eachLimited'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CLOSED_ISSUE_WORDS,
  ISSUE_EXCERPT_CHARS,
  ISSUES_PER_TRACKER,
  ISSUE_PAGE_DEFAULT,
  ISSUE_PAGE_MAX,
  ISSUE_SEARCH_LIMIT,
  filterIssues,
  issueBrief,
  issueStateOf,
  issueSubject,
  mentionsIssue,
  type IssueFilter,
  type IssueList,
  type IssueState,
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
import type { Workspace } from '../workspace/workspace'
import type { ConnectorIssueRow } from '../connectors/service'
import type { TrackerRead } from '../connectors/trackers'
import type { ForgeTrackerRead } from '../workspace/forge/trackerIssues'
import { ForgeError, forgeRemoteOf, issueDetails, serviceOf } from '../workspace/forge'
import {
  githubInvolvedIssues,
  githubIssueByNumber,
  githubRepositoryIssues,
  githubSearchIssues,
} from '../workspace/forge/trackerIssues'
import { gitlabProjectOf, listTrackerIssues, searchTrackerIssues } from '../workspace/forge/gitlab'
import { subjectKey } from './threads'
import { startCursor, type ListCursor } from '@ramu/shared/listPages'

/** How long a read of every tracker answers the list before the trackers are asked again. */
const FRESH = 60_000
/** Repositories read at once; each read is a CLI or API call. */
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
  /** Open GitHub issues anywhere that involve the account a checkout signs in with, from `cursor` when given. */
  involved(root: string, cursor?: ListCursor): Promise<ForgeTrackerRead | null>
  /** Ramu's built-in Jira and Linear connectors that are signed in. */
  connectors(): { id: string; label: string; tracker: BuiltInTracker }[]
  /** A connector's issues; `closed` adds its recently finished ones. */
  connectorIssues(
    id: string,
    limit: number,
    closed: boolean,
    search?: TrackerRead['search'],
  ): Promise<ConnectorIssueRow[]>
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

/** A forge list read past its first page, and where it continues. */
type Continuation =
  | { kind: 'repository'; root: string; service: ForgeTracker; projectId: string; repoId: string; cursor: ListCursor }
  | { kind: 'involved'; root: string; cursor: ListCursor }

interface Snapshot {
  at: number
  /** Whether finished issues were asked for, which built-in trackers read only then. */
  closed: boolean
  trackers: IssueTracker[]
  issues: ReadIssue[]
  errors: IssueList['errors']
  /** Forge lists with more issues than read, which Load more reads on from. */
  continuations: Continuation[]
  /** Pages read past the first, which the next read of every tracker reads again. */
  depth: number
  /** Trackers whose list holds only its first issues: their service cannot page, or the index is full. */
  capped: string[]
  /** Each project repository's `owner/repo` (lowercase), so issues read elsewhere find their project. */
  homes: Map<string, { projectId: string; repoId: string }>
  repositories: SearchedRepository[]
}

interface SearchRead {
  issues: ReadIssue[]
  errors: IssueList['errors']
  capped: string[]
}

/** Pages one list asks to read on at most, so a request for many issues cannot hold the host for long. */
const DEEPEN_ROUNDS = 5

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
    trackerIssues(
      name: BuiltInTracker,
      limit: number,
      closed: boolean,
      search?: TrackerRead['search'],
    ): Promise<ConnectorIssueRow[]>
  } | null,
): IssueSources {
  return {
    service: async (root) => {
      const service = await serviceOf(root)
      return service === 'github' || service === 'gitlab' ? service : null
    },
    repository: async (root, service, cursor) => {
      try {
        if (service === 'gitlab') {
          const project = await gitlabProjectOf(root)
          return { ...(await listTrackerIssues(root, cursor)), name: project?.path ?? null }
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
    involved: githubInvolvedIssues,
    connectors: () => connectors?.issueSources() ?? [],
    githubSearch: githubSearchIssues,
    githubIssue: githubIssueByNumber,
    gitlabSearch: searchTrackerIssues,
    connectorIssues: (id, limit, closed, search) => {
      if (!connectors) return Promise.reject(new Error('Connectors are unavailable.'))
      const tracker = connectors.issueSources().find((source) => source.id === id)?.tracker
      return tracker
        ? connectors.trackerIssues(tracker, limit, closed, search)
        : Promise.reject(new Error(`${id} is not signed in on this host.`))
    },
  }
}

const excerpt = (text: string) =>
  text.length > ISSUE_EXCERPT_CHARS ? `${text.slice(0, ISSUE_EXCERPT_CHARS).trimEnd()}…` : text.trim()

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const unlinked = (issue: ReadIssue): TrackedIssue => ({ ...issue, threads: [], pullRequests: [] })

/**
 * Adds an issue unless the index is full; one read twice (a repository's own list and a search) keeps what either
 * read knew of it.
 */
function mergeIssue(issues: Map<string, ReadIssue>, issue: ReadIssue): void {
  const previous = issues.get(issue.id)
  if (!previous) {
    if (issues.size < MAX_ISSUES) issues.set(issue.id, issue)
    return
  }
  issues.set(issue.id, {
    ...previous,
    assignedToMe: previous.assignedToMe || issue.assignedToMe,
    projectId: previous.projectId ?? issue.projectId,
    repoId: previous.repoId ?? issue.repoId,
  })
}

/** A forge read's issues, each in the project of its repository: `own`'s when read from it, else by name. */
function forgeIssues(
  read: ForgeTrackerRead,
  service: ForgeTracker,
  homes: ReadonlyMap<string, { projectId: string; repoId: string }>,
  own: { projectId: string; repoId: string } | null,
): ReadIssue[] {
  const me = read.viewer?.toLowerCase()
  return read.issues.slice(0, ISSUES_PER_TRACKER).map((issue) => {
    const home = homes.get(issue.repository.toLowerCase())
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
  private reading: Promise<Snapshot> | null = null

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
    for (
      let round = 0;
      round < DEEPEN_ROUNDS && snapshot.continuations.length && matching(snapshot) < wanted;
      round++
    ) {
      const deeper = await this.deepen(snapshot)
      if (deeper === snapshot) break
      snapshot = deeper
    }
    const { issues, total } = filterIssues(snapshot.issues.map(unlinked), filter)
    const linked = this.linker()
    return {
      available: snapshot.trackers.length > 0,
      trackers: snapshot.trackers,
      projects: this.projectsOf(snapshot.issues),
      issues: issues.map(linked),
      total,
      errors: snapshot.errors,
      more: total > wanted || snapshot.continuations.length > 0,
      ...(snapshot.capped.length ? { capped: snapshot.capped } : {}),
    }
  }

  /** The projects these issues are in, by name. */
  private projectsOf(issues: readonly ReadIssue[]): IssueList['projects'] {
    const names = new Map(this.workspace.listProjects().map((project) => [project.id, project.name]))
    return [...new Set(issues.flatMap((issue) => (issue.projectId ? [issue.projectId] : [])))]
      .filter((id) => names.has(id))
      .map((id) => ({ id, name: names.get(id)! }))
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
      available: snapshot.trackers.length > 0,
      trackers: snapshot.trackers,
      projects: this.projectsOf(read.issues),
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
          const rows = await this.sources.connectorIssues(source.id, ISSUE_SEARCH_LIMIT, state !== 'open', {
            query,
            state,
          })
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

  /** The snapshot with one more page of every list that continues; lists asking at once share one read. */
  private deepen(snapshot: Snapshot): Promise<Snapshot> {
    if (this.deepening?.from === snapshot) return this.deepening.next
    const next = this.readOn(snapshot).then((deeper) => {
      // A newer read of every tracker replaced this one meanwhile; it already reads to the same depth.
      if (this.snapshot === snapshot) this.snapshot = deeper
      return this.snapshot ?? deeper
    })
    this.deepening = { from: snapshot, next }
    return next.finally(() => {
      if (this.deepening?.next === next) this.deepening = null
    })
  }

  /** One more page of each list in `snapshot` that continues, added to its issues. */
  private async readOn(snapshot: Snapshot): Promise<Snapshot> {
    if (!snapshot.continuations.length) return snapshot
    const issues = new Map(snapshot.issues.map((issue) => [issue.id, issue]))
    const errors = [...snapshot.errors]
    const continuations: Continuation[] = []
    const capped = new Set(snapshot.capped)
    await eachLimited(snapshot.continuations, READS, async (continuation) => {
      try {
        const read =
          continuation.kind === 'repository'
            ? await this.sources.repository(continuation.root, continuation.service, continuation.cursor)
            : await this.sources.involved(continuation.root, continuation.cursor)
        if (!read) return
        const service = continuation.kind === 'repository' ? continuation.service : 'github'
        for (const issue of forgeIssues(
          read,
          service,
          snapshot.homes,
          continuation.kind === 'repository' ? continuation : null,
        ))
          mergeIssue(issues, issue)
        if (read.cursor) continuations.push({ ...continuation, cursor: read.cursor })
      } catch (error) {
        const service = continuation.kind === 'repository' ? continuation.service : 'github'
        errors.push({ tracker: service, message: message(error) })
        // The list is read on from the same place next time.
        continuations.push(continuation)
      }
    })
    const full = issues.size >= MAX_ISSUES
    if (full)
      for (const continuation of continuations)
        capped.add(FORGE_NAMES[continuation.kind === 'repository' ? continuation.service : 'github'])
    return {
      ...snapshot,
      issues: [...issues.values()],
      errors,
      continuations: full ? [] : continuations,
      depth: snapshot.depth + 1,
      capped: [...capped],
    }
  }

  /** One issue by its address, read again when the last read does not have it. */
  async find(id: string): Promise<ReadIssue> {
    const found =
      (await this.current(false, this.snapshot?.closed ?? false)).issues.find((issue) => issue.id === id) ??
      this.found.get(id) ??
      (await this.current(true, true)).issues.find((issue) => issue.id === id)
    if (!found) throw new Error('That issue is no longer listed. Refresh the issues and try again.')
    return found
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
    return { prompt: issueBrief(issue), projectId: issue.projectId }
  }

  /**
   * Links a thread to an issue: its subject becomes the issue's address, so work handed to threads about the same issue
   * continues it, and a forge issue in its project is closed by its pull request.
   */
  async attach(taskId: string, id: string): Promise<void> {
    this.workspace.getTask(taskId)
    const issue = await this.find(id)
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
    const depth = this.snapshot?.depth ?? 0
    const snapshot = this.snapshot
    if (!force && snapshot && Date.now() - snapshot.at < FRESH && (snapshot.closed || !closed))
      return Promise.resolve(snapshot)
    const reading = this.reading
    // A read already under way answers too, unless it leaves out the finished issues this one asks for.
    if (reading && (!closed || this.readingClosed)) return reading
    this.readingClosed = closed
    const next = this.read(closed, depth)
      .then((read) => (this.snapshot = read))
      .finally(() => {
        if (this.reading === next) this.reading = null
      })
    this.reading = next
    return next
  }

  private readingClosed = false

  /**
   * Every tracker's first page, then `depth` more pages of each list that continues, so the issues Load more had
   * reached are read again too.
   */
  private async read(closed: boolean, depth: number): Promise<Snapshot> {
    const trackers = new Map<string, IssueTracker>()
    const errors: IssueList['errors'] = []
    const issues = new Map<string, ReadIssue>()
    const capped = new Set<string>()
    const continuations: Continuation[] = []
    const projects = this.workspace.listProjects().filter((project) => project.id !== NO_PROJECT)
    // Each repository's own issues map to its project; issues read elsewhere find their project by repository name.
    const homes = new Map<string, { projectId: string; repoId: string }>()
    const searched: SearchedRepository[] = []
    const accounts = new Map<string, string>()
    const reads: { service: ForgeTracker; read: ForgeTrackerRead; own: Continuation | null }[] = []
    const repositories = projects.flatMap((project) =>
      this.workspace
        .listRepositories(project.id)
        .filter((repo) => existsSync(join(repo.root, '.git')))
        .map((repo) => ({ project, repo })),
    )
    // Jira and Linear need nothing from the repositories, so their reads start now and run beside them.
    const connectorReads = this.sources.connectors().map((source) => ({
      source,
      rows: this.sources.connectorIssues(source.id, ISSUES_PER_TRACKER, closed),
    }))
    for (const { rows } of connectorReads) rows.catch(() => {})
    await eachLimited(repositories, READS, async ({ project, repo }) => {
      const service = await this.sources.service(repo.root).catch(() => null)
      if (!service) return
      try {
        const read = await this.sources.repository(repo.root, service)
        if (!read) return
        trackers.set(service, { id: service, kind: service, name: FORGE_NAMES[service] })
        if (read.name) homes.set(read.name.toLowerCase(), { projectId: project.id, repoId: repo.id })
        searched.push({
          service,
          root: repo.root,
          name: read.name,
          account: `${service} ${read.origin ?? ''} ${read.viewer ?? ''}`,
          projectId: project.id,
          repoId: repo.id,
        })
        if (service === 'github' && read.viewer && !accounts.has(read.viewer)) accounts.set(read.viewer, repo.root)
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
        if (read.capped) capped.add(FORGE_NAMES[service])
      } catch (error) {
        trackers.set(service, { id: service, kind: service, name: FORGE_NAMES[service] })
        errors.push({ tracker: service, message: `${repo.name}: ${message(error)}` })
      }
    })
    // Each GitHub account's own search is independent of the others.
    const roots = [...accounts.values()]
    const involved = await Promise.allSettled(roots.map((root) => this.sources.involved(root)))
    for (const [index, result] of involved.entries())
      if (result.status === 'rejected') errors.push({ tracker: 'github', message: message(result.reason) })
      else if (result.value) {
        reads.push({ service: 'github', read: result.value, own: null })
        if (result.value.cursor)
          continuations.push({ kind: 'involved', root: roots[index]!, cursor: result.value.cursor })
      }
    for (const { service, read, own } of reads)
      for (const issue of forgeIssues(read, service, homes, own?.kind === 'repository' ? own : null))
        mergeIssue(issues, issue)
    for (const { source, rows } of connectorReads) {
      const tracker = source.tracker
      trackers.set(tracker, { id: tracker, kind: tracker, name: source.label })
      try {
        const read = await rows
        // Built-in trackers give their newest issues in one read; a full read may have left older ones out.
        if (read.length >= ISSUES_PER_TRACKER) capped.add(source.label)
        for (const row of read) mergeIssue(issues, connectorIssue(row, tracker, projects))
      } catch (error) {
        errors.push({ tracker, message: message(error) })
      }
    }
    let snapshot: Snapshot = {
      at: Date.now(),
      closed,
      trackers: [...trackers.values()],
      issues: [...issues.values()],
      errors,
      continuations,
      depth: 0,
      capped: [...capped],
      homes,
      repositories: searched,
    }
    while (snapshot.depth < depth && snapshot.continuations.length) snapshot = await this.readOn(snapshot)
    return snapshot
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
        threads: threads.map(({ task }) => ({ taskId: task.id, title: task.title })),
        pullRequests: [...pullRequests.values()],
      }
    }
  }
}
