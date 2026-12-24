import { RepeatedFailures } from './repeatedFailures'
import { eachLimited } from '../eachLimited'
import type {
  PullRequestDraftBatch,
  PullRequestList,
  PullRequestPage,
  PullRequestPageRequest,
  PullRequestRole,
  PullRequestSummary,
  PullRequestViewerReview,
  PullRequestWaiting,
  RepositoryBinding,
  RepositoryPullRequests,
  ReviewVerdict,
  Task,
  TaskPullRequest,
} from '@ramu/shared/types'
import { existsSync } from 'node:fs'
import { draftsReady, unsentReplies } from '@ramu/shared/pullRequestRoles'
import { taskPullRequestOf } from '@ramu/shared/pullRequestState'
import { join } from 'node:path'
import { NO_PROJECT } from '@ramu/shared/types'
import {
  dismissedApprovals,
  outsidePlace,
  outsideRepoId,
  outsideRepository,
  pullRequestReviewStage,
  pullRequestStage,
  withPullRequestHead,
} from '@ramu/shared/pullRequests'
import type { Workspace } from '../workspace/workspace'
import type { AgentService } from '../agent'
import {
  ForgeError,
  forgeRemoteOf,
  listGithubPullRequestsAcross,
  listInvolvedElsewhere,
  listInvolvedPullRequests,
  listPullRequests,
  listRepositoryPullRequests,
  pullRequestPage,
  resolvedAccountChoice,
} from '../workspace/forge'
import type { InvolvedPullRequest } from '../workspace/forge/adapter'
import { bitbucketRepositoryOf, parseBitbucketRemote } from '../workspace/forge/bitbucket'
import { azureRepositoryOf } from '../workspace/forge/azure'
import { standInCheckout } from '../workspace/forge/standIn'
import { currentBranch } from '../workspace/git'

const LINKS_KEY = 'pull-request-links'
/** Pull requests removed from a thread by hand, per thread, so the branch match does not link them back. */
const UNLINKED_KEY = 'pull-request-unlinked'
/** How old a repository's list may be before the background look reads it again. */
const STALE = 3 * 60_000
/** The same with nobody connected: dashboards that notify still need the lists, only not as often. */
const UNWATCHED_STALE = 5 * 60_000
/** A repository whose changes arrive as live updates is read on these only as a safety net for a missed delivery. */
const LIVE_STALE = 10 * 60_000
/** A repository whose service is unavailable (signed out, no CLI) is asked again only this often. */
const UNAVAILABLE_PAUSE = 10 * 60_000
const RATE_LIMIT_PAUSE = 10 * 60_000
/** Repositories read at once for the Pull requests page and the background look; each read is a CLI or API call. */
const OVERVIEW_READS = 6
/** Maximum GitHub repositories batched into a single cross-repository GraphQL search, matching T3 Code. */
const GITHUB_BATCH_CHUNK = 50

/** A thread's pull request, kept with what was last seen of it so the row stays right between looks. */
interface Link {
  repoId: string
  url: string
  number: number
  snapshot: Pick<
    PullRequestSummary,
    'title' | 'state' | 'draft' | 'checks' | 'reviewDecision' | 'mergeable' | 'openThreads' | 'waiting' | 'approvedBy'
  > & {
    role?: PullRequestRole
    headCommit?: string
    viewerReview?: Pick<PullRequestViewerReview, 'verdict' | 'current' | 'reviewedAt' | 'latestCommitAt'>
    reviewedCommit?: string
    reviewedVerdict?: ReviewVerdict
    reviewedAt?: number
  }
}

interface Entry {
  at: number
  list: PullRequestList | null
  /** Whether `list` already includes recently merged and closed pull requests. */
  hasClosed?: boolean
  /** The branch the repository's own checkout had out at that look, for current-checkout threads. */
  checkedOut: string | null
  pending?: Promise<PullRequestList | null>
  retryAt?: number
  error?: string
}

const isRateLimitError = (error: unknown): boolean =>
  (error instanceof ForgeError && error.status === 429) ||
  /rate limit|HTTP 429|secondary rate|abuse detection/i.test(error instanceof Error ? error.message : String(error))

const retryAtOf = (error: unknown, fallbackMs: number): number =>
  error instanceof ForgeError && error.retryAt && error.retryAt > Date.now() ? error.retryAt : Date.now() + fallbackMs

/**
 * Pull requests per repository, read in the background for repositories with threads and on demand for the list. It
 * links each pull request to the thread working on its branch, so thread rows on every device show its state.
 */
export class PullRequestIndex {
  private readonly entries = new Map<string, Entry>()
  private running: Promise<void> | null = null
  private stopping = false
  /** Supplied by the draft service: drafted replies or reviews waiting per pull request URL. */
  drafts: () => PullRequestDraftBatch[] = () => []
  /** Supplied by the host: whether any app is connected to see the lists. The look after one connects catches up. */
  watched: () => boolean = () => true
  /** Supplied by the host: whether a repository root's pull request changes arrive as live updates. */
  liveRoot: (root: string) => boolean = () => false

  private readonly listFailures = new RepeatedFailures('Pull request list')
  private readonly elsewhereFailures = new RepeatedFailures('Pull requests elsewhere')

  constructor(
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly changed: () => void,
    /** Where repositories no project holds on GitLab, Bitbucket and Azure DevOps get their stand-in checkouts. */
    private readonly standIns?: string,
  ) {}

  /** Read once per process: thread lists ask for every thread's link on each refresh. */
  private cached: Record<string, Link[]> | null = null

  private links(): Record<string, Link[]> {
    this.cached ??= this.workspace.getAppState<Record<string, Link[]>>(LINKS_KEY, {})
    return this.cached
  }

  private saveLinks(next: Record<string, Link[]>): boolean {
    if (JSON.stringify(next) === JSON.stringify(this.links())) return false
    this.workspace.setAppState(LINKS_KEY, next)
    this.cached = next
    return true
  }

  private unlinkedCache: Record<string, string[]> | null = null

  private unlinked(): Record<string, string[]> {
    this.unlinkedCache ??= this.workspace.getAppState<Record<string, string[]>>(UNLINKED_KEY, {})
    return this.unlinkedCache
  }

  private saveUnlinked(next: Record<string, string[]>): void {
    this.workspace.setAppState(UNLINKED_KEY, next)
    this.unlinkedCache = next
  }

  /** Whether the person removed this pull request from this thread, so nothing links it back on its own. */
  private dismissed(taskId: string, url: string): boolean {
    return this.unlinked()[taskId]?.includes(url) ?? false
  }

  /**
   * Removes a pull request from a thread and keeps it off: the thread's branch matching it no longer links it again.
   * Linking it on purpose brings it back.
   */
  unlink(taskId: string, url: string): void {
    const all = this.links()
    const current = all[taskId] ?? []
    const unlinked = this.unlinked()
    this.saveUnlinked({ ...unlinked, [taskId]: [...new Set([...(unlinked[taskId] ?? []), url])].slice(-50) })
    if (!current.some((entry) => entry.url === url)) return
    const rest = current.filter((entry) => entry.url !== url)
    const { [taskId]: _removed, ...others } = all
    if (this.saveLinks(rest.length ? { ...others, [taskId]: rest } : others)) this.changed()
  }

  /** Every pull request linked to a thread, newest link last, as its rows show them. */
  linksOf(task: Task): TaskPullRequest[] {
    return (this.links()[task.id] ?? []).map((entry) => this.rowOf(task, entry))
  }

  private rowOf(task: Task, entry: Link): TaskPullRequest {
    const { draftsReady, agentWorking, prepared, hasReviewDraft } = this.localState(entry.url, [task.id])
    const role: PullRequestRole | undefined = hasReviewDraft
      ? 'reviewer'
      : (entry.snapshot.role ??
        (entry.snapshot.reviewedVerdict || entry.snapshot.reviewedCommit || entry.snapshot.viewerReview
          ? 'reviewer'
          : undefined))
    const reviewStage =
      role === 'reviewer'
        ? pullRequestReviewStage(entry.snapshot, { draftsReady, agentWorking, hasReviewDraft })
        : undefined
    return {
      repoId: entry.repoId,
      number: entry.number,
      title: entry.snapshot.title,
      url: entry.url,
      state: entry.snapshot.state,
      draft: entry.snapshot.draft,
      stage: pullRequestStage(entry.snapshot, { draftsReady, agentWorking }),
      ...(entry.snapshot.checks ? { checks: entry.snapshot.checks } : {}),
      ...(role ? { role } : {}),
      ...(reviewStage ? { reviewStage } : {}),
      ...(draftsReady && prepared ? { prepared } : {}),
      ...(role !== 'reviewer' && entry.snapshot.waiting ? { waiting: entry.snapshot.waiting } : {}),
    }
  }

  /** Records that a thread works on a pull request: created, watched, opened or linked from Ramu. */
  link(
    taskId: string,
    repoId: string,
    pr: Pick<PullRequestSummary, 'url' | 'number'> & Partial<Link['snapshot']>,
  ): void {
    const all = this.links()
    const current = all[taskId] ?? []
    const previous = current.find((entry) => entry.url === pr.url)
    const known = this.known().find((entry) => entry.pr.url === pr.url)?.pr
    const role =
      pr.role ?? previous?.snapshot.role ?? (known ? (known.group === 'mine' ? 'author' : 'reviewer') : undefined)
    const headCommit = pr.headCommit ?? previous?.snapshot.headCommit ?? known?.headCommit
    const viewerReview = pr.viewerReview ?? previous?.snapshot.viewerReview ?? viewerReviewOf(known?.viewerReview)
    const snapshot: Link['snapshot'] = {
      title: pr.title ?? previous?.snapshot.title ?? '',
      state: pr.state ?? previous?.snapshot.state ?? 'open',
      draft: pr.draft ?? previous?.snapshot.draft ?? false,
      checks: pr.checks ?? previous?.snapshot.checks ?? null,
      reviewDecision: pr.reviewDecision ?? previous?.snapshot.reviewDecision ?? null,
      mergeable: pr.mergeable ?? previous?.snapshot.mergeable ?? 'unknown',
      openThreads: pr.openThreads ?? previous?.snapshot.openThreads ?? null,
      // A look that does not say (a watch reads less than the list) keeps what the list last said.
      ...((pr.waiting ?? previous?.snapshot.waiting) ? { waiting: pr.waiting ?? previous?.snapshot.waiting } : {}),
      ...(previous?.snapshot.approvedBy ? { approvedBy: previous.snapshot.approvedBy } : {}),
      ...(role ? { role } : {}),
      ...(headCommit ? { headCommit } : {}),
      ...(viewerReview ? { viewerReview } : {}),
      ...(previous?.snapshot.reviewedCommit ? { reviewedCommit: previous.snapshot.reviewedCommit } : {}),
      ...(previous?.snapshot.reviewedVerdict ? { reviewedVerdict: previous.snapshot.reviewedVerdict } : {}),
      ...(previous?.snapshot.reviewedAt !== undefined ? { reviewedAt: previous.snapshot.reviewedAt } : {}),
    }
    const next = [
      ...current.filter((entry) => entry.url !== pr.url),
      { repoId, url: pr.url, number: pr.number, snapshot },
    ]
    if (this.dismissed(taskId, pr.url)) {
      const unlinked = this.unlinked()
      this.saveUnlinked({ ...unlinked, [taskId]: unlinked[taskId]!.filter((entry) => entry !== pr.url) })
    }
    if (this.saveLinks({ ...all, [taskId]: next })) this.changed()
    this.tell(taskId, next)
  }

  /**
   * Records that the person sent a review on this pull request so linked review threads immediately show the
   * submitted state and can detect later pushes by comparing `headCommit` with `reviewedCommit`.
   */
  recordReview(url: string, review: { verdict?: ReviewVerdict; commit?: string; taskId?: string }): void {
    const all = this.links()
    const knownHead = this.known().find((entry) => entry.pr.url === url)?.pr.headCommit
    const at = Date.now()
    let updated = false
    const next: Record<string, Link[]> = {}
    for (const [taskId, links] of Object.entries(all)) {
      if (review.taskId && taskId !== review.taskId) {
        next[taskId] = links
        continue
      }
      next[taskId] = links.map((entry) => {
        if (entry.url !== url) return entry
        updated = true
        const commit = review.commit ?? entry.snapshot.headCommit ?? knownHead
        return {
          ...entry,
          snapshot: {
            ...entry.snapshot,
            role: 'reviewer',
            ...(commit ? { headCommit: entry.snapshot.headCommit ?? commit, reviewedCommit: commit } : {}),
            ...(review.verdict ? { reviewedVerdict: review.verdict } : {}),
            reviewedAt: at,
          },
        }
      })
    }
    if (updated && this.saveLinks(next)) this.changed()
  }

  /**
   * Told a thread's pull requests each time one is linked and on each look at their repository, so work that follows a
   * pull request (linking it on the issue the thread came from) runs once it exists and can wait for a later look.
   */
  onLinked:
    ((taskId: string, links: { url: string; title: string; state: Link['snapshot']['state'] }[]) => void) | null = null

  private tell(taskId: string, links: readonly Link[]) {
    this.onLinked?.(
      taskId,
      links.map((entry) => ({ url: entry.url, title: entry.snapshot.title, state: entry.snapshot.state })),
    )
  }

  /** The pull requests of every repository the index has read, as last read, with no new read. */
  known(): { repoId: string; pr: PullRequestSummary }[] {
    return [...this.entries].flatMap(([repoId, entry]) =>
      (entry.list?.pullRequests ?? []).map((pr) => ({ repoId, pr })),
    )
  }

  /** Threads already working on this pull request, newest link last. */
  threadsFor(url: string): string[] {
    return Object.entries(this.links())
      .filter(([, links]) => links.some((entry) => entry.url === url))
      .map(([taskId]) => taskId)
  }

  /** What a thread's pull request waits on people for, as its Git host last said. */
  waitingOf(taskId: string, url: string): PullRequestWaiting | undefined {
    return this.links()[taskId]?.find((entry) => entry.url === url)?.snapshot.waiting
  }

  /**
   * What a thread row shows: the most urgent open pull request (the latest among equals), otherwise the latest one,
   * with the thread's others behind a count.
   */
  forTask(task: Task): TaskPullRequest | null {
    return taskPullRequestOf(this.linksOf(task))
  }

  /** The checks on a thread's pull request as its Git host last said, for the same pull request its row shows. */
  checksOf(task: Task): PullRequestSummary['checks'] {
    const chosen = this.forTask(task)
    if (!chosen) return null
    return this.links()[task.id]?.find((entry) => entry.url === chosen.url)?.snapshot.checks ?? null
  }

  /** What Ramu itself knows about a pull request: replies drafted for it, or an agent of these threads working on it. */
  private localState(
    url: string,
    taskIds: string[],
  ): {
    draftsReady: boolean
    agentWorking: boolean
    prepared?: TaskPullRequest['prepared']
    hasReviewDraft: boolean
  } {
    const batch = this.drafts().find((entry) => entry.url === url)
    if (!batch) return { draftsReady: false, agentWorking: false, hasReviewDraft: false }
    const waiting = unsentReplies(batch).length
    const drafted = draftsReady(batch)
    const working = taskIds.some((taskId) =>
      this.agents.list(taskId).some((session) => session.id === batch.sessionId && session.state === 'running'),
    )
    return {
      draftsReady: drafted && !working,
      agentWorking: working,
      prepared: batch.kind === 'review' ? { kind: 'review' } : { kind: 'replies', count: waiting },
      hasReviewDraft: batch.kind === 'review',
    }
  }

  /**
   * Every Git repository of every project, read through the same cache as the per-repository list, a few at a time.
   * One repository failing leaves its error on its own entry rather than failing the page.
   */
  overview(options: { includeClosed: boolean; force: boolean }): Promise<RepositoryPullRequests[]> {
    // Every window and phone polls this page: those asking while it is read share the reading, and one that does not
    // ask for a refresh takes a refresh under way too.
    const key = (force: boolean) => `${options.includeClosed}|${force}`
    const running = this.overviews.get(key(true)) ?? (options.force ? undefined : this.overviews.get(key(false)))
    if (running) return running
    const reading = this.readOverview(options).finally(() => {
      if (this.overviews.get(key(options.force)) === reading) this.overviews.delete(key(options.force))
    })
    this.overviews.set(key(options.force), reading)
    return reading
  }
  private readonly overviews = new Map<string, Promise<RepositoryPullRequests[]>>()

  private async readOverview(options: { includeClosed: boolean; force: boolean }): Promise<RepositoryPullRequests[]> {
    const repositories = this.workspace
      .listProjects()
      .filter((project) => project.id !== NO_PROJECT)
      .flatMap((project) =>
        this.workspace
          .listRepositories(project.id)
          .filter((repo) => existsSync(join(repo.root, '.git')))
          .map((repo) => ({ project, repo })),
      )
    const titles = this.threadTitles()
    const results: RepositoryPullRequests[] = new Array(repositories.length)
    // The search for pull requests elsewhere starts with the repositories, through the checkouts it used last time; a
    // refresh asked for searches again from here, not after every repository answered.
    const startedAt = Date.now()
    const involvedEarly = options.includeClosed ? null : this.involvedEarly(!!options.force)
    // Batch stale GitHub repositories on the same host and account into one GraphQL search, as T3 Code does.
    await this.prefetchGithubBatches(
      repositories.map(({ repo }) => ({ repoId: repo.id, root: repo.root })),
      { includeClosed: options.includeClosed, force: options.force, maxAge: STALE },
    )
    await eachLimited(repositories, OVERVIEW_READS, async ({ project, repo }, position) => {
      const base = { projectId: project.id, projectName: project.name, repoId: repo.id, repoName: repo.name }
      const entry = this.entries.get(repo.id)
      const now = Date.now()
      if (!options.force && entry?.retryAt && now < entry.retryAt && entry.error) {
        const kept = entry.list
        results[position] = {
          ...base,
          availability: kept?.availability ?? 'ready',
          ...(kept?.service ? { service: kept.service } : {}),
          viewer: kept?.viewer ?? null,
          pullRequests: kept?.pullRequests ?? [],
          ...(kept?.more ? { more: kept.more } : {}),
          ...(kept?.capped ? { capped: kept.capped } : {}),
          ...this.annotate(kept?.pullRequests ?? [], titles),
          error: entry.error,
          retryAt: entry.retryAt,
        }
        return
      }
      try {
        // The page refreshes on its own timer and on request; a list the background look read recently is current enough.
        const list = await this.list(repo.root, repo.id, { ...options, maxAge: STALE })
        results[position] = { ...base, ...list, ...this.annotate(list.pullRequests, titles) }
      } catch (error) {
        const cached = this.entries.get(repo.id)
        const kept = cached?.list
        const retryAt =
          error instanceof ForgeError && error.retryAt && error.retryAt > Date.now()
            ? error.retryAt
            : cached?.retryAt && cached.retryAt > Date.now()
              ? cached.retryAt
              : undefined
        results[position] = {
          ...base,
          availability: kept?.availability ?? 'ready',
          ...(kept?.service ? { service: kept.service } : {}),
          viewer: kept?.viewer ?? null,
          pullRequests: kept?.pullRequests ?? [],
          ...(kept?.more ? { more: kept.more } : {}),
          ...(kept?.capped ? { capped: kept.capped } : {}),
          ...this.annotate(kept?.pullRequests ?? [], titles),
          error: error instanceof Error ? error.message : String(error),
          ...(retryAt ? { retryAt } : {}),
        }
      }
    })
    await involvedEarly
    const seen = new Set<string>()
    const listed = results.map((entry) => {
      const pullRequests = entry.pullRequests.filter((pr) => !seen.has(pr.url))
      for (const pr of pullRequests) seen.add(pr.url)
      return { ...entry, pullRequests }
    })
    if (options.includeClosed) return listed
    return [...listed, ...(await this.involvedElsewhere(listed, repositories, seen, options.force, startedAt))]
  }

  /** Ramu's own state for listed pull requests: the threads working on each and replies drafted for it. */
  private annotate(pullRequests: readonly PullRequestSummary[], titles: Map<string, string>) {
    const threads: Record<string, { taskId: string; title: string }[]> = {}
    const local: RepositoryPullRequests['local'] = {}
    for (const pr of pullRequests) {
      const linked = this.threadsFor(pr.url).filter((taskId) => titles.has(taskId))
      if (linked.length) threads[pr.url] = linked.map((taskId) => ({ taskId, title: titles.get(taskId)! }))
      const { draftsReady, agentWorking } = this.localState(pr.url, linked)
      if (draftsReady || agentWorking) local[pr.url] = { draftsReady, agentWorking }
    }
    return { threads, local }
  }

  private threadTitles() {
    return new Map(
      this.workspace
        .listTaskBasics()
        .filter((task) => task.status !== 'archived')
        .map((task) => [task.id, task.title]),
    )
  }

  /**
   * Load more on the Pull requests page: the next page of each repository's list from the cursor its last page gave, a
   * few repositories at a time. A repository that fails keeps its cursor and says why; the others still answer.
   */
  async page(requests: readonly PullRequestPageRequest[]): Promise<PullRequestPage[]> {
    const titles = this.threadTitles()
    const results: PullRequestPage[] = new Array(requests.length)
    await eachLimited(requests, OVERVIEW_READS, async ({ repoId, cursor }, position) => {
      try {
        if (outsideRepository(repoId)) throw new Error('Pull requests found elsewhere list only their first page.')
        const read = await pullRequestPage(this.workspace.getRepository(repoId).root, cursor)
        results[position] = {
          repoId,
          pullRequests: read.pullRequests,
          cursor: read.cursor,
          ...this.annotate(read.pullRequests, titles),
        }
      } catch (error) {
        results[position] = {
          repoId,
          pullRequests: [],
          threads: {},
          local: {},
          cursor,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    })
    return results
  }

  /** The last search for pull requests involving each GitHub account, by the checkout it signed in through. */
  private involved = new Map<string, { at: number; rows: Awaited<ReturnType<typeof listInvolvedPullRequests>> }>()
  /** Rate-limit backoff for involved-PR searches per checkout root, so failed searches do not hammer GitHub. */
  private involvedRetryAt = new Map<string, number>()
  /** Searches running now, so the phone and the desktop asking at once share one. */
  private searching = new Map<
    string,
    Promise<{ at: number; rows: Awaited<ReturnType<typeof listInvolvedPullRequests>> }>
  >()

  private searchInvolved(root: string) {
    const running = this.searching.get(root)
    if (running) return running
    const search = listInvolvedPullRequests(root)
      .then((rows) => {
        this.involvedRetryAt.delete(root)
        const entry = { at: Date.now(), rows }
        this.involved.set(root, entry)
        return entry
      })
      .catch((error: unknown) => {
        if (isRateLimitError(error)) this.involvedRetryAt.set(root, retryAtOf(error, RATE_LIMIT_PAUSE))
        throw error
      })
      .finally(() => this.searching.delete(root))
    this.searching.set(root, search)
    return search
  }

  /**
   * Refreshes stale searches (every one, when the person asked for a refresh) through the checkouts that found results
   * before; failures wait for the usual search.
   */
  private involvedEarly(force: boolean): Promise<unknown> {
    const now = Date.now()
    return Promise.all(
      [...this.involved]
        .filter(([root, entry]) => {
          const retryAt = this.involvedRetryAt.get(root)
          if (!force && retryAt && now < retryAt) return false
          return force || now - entry.at >= STALE
        })
        .map(([root]) => this.searchInvolved(root).catch(() => null)),
    )
  }
  /**
   * The checkout whose account found each repository in no project, by lowercase `owner/repo`. Kept after the search
   * stops listing it, so a pull request open in full still reads once it is merged.
   */
  private outsideRoots = new Map<string, string>()

  /**
   * Where calls for a repository no project holds run (`repoId` is its `outside:` id): for GitHub, the checkout whose
   * account found pull requests in it, so they are read and acted on as that account; elsewhere, a stand-in checkout
   * whose remote is the repository, read with the service's own sign-in. Null when no search here has listed it.
   */
  async outsideRoot(repoId: string): Promise<string | null> {
    const place = outsidePlace(repoId)
    const repository = outsideRepository(repoId)
    if (!repository) return null
    const key = place ? repoId.toLowerCase() : repository.toLowerCase()
    const known = () => (place ? this.elsewhereRemotes.has(key) : this.outsideRoots.has(key))
    if (!known())
      // A restarted host has not searched yet; the page's list came from before.
      await this.overview({ includeClosed: false, force: false }).catch(() => [])
    if (!place) return this.outsideRoots.get(key) ?? null
    const remote = this.elsewhereRemotes.get(key)
    return remote && this.standIns ? standInCheckout(this.standIns, remote) : null
  }

  /** The remote of each repository a search found on GitLab, Bitbucket or Azure DevOps, by lowercase `outside:` id. */
  private elsewhereRemotes = new Map<string, string>()
  /** The last search of GitLab, Bitbucket and Azure DevOps accounts, and one running now. */
  private elsewhere: { at: number; rows: InvolvedPullRequest[] } | null = null
  private searchingElsewhere: Promise<{ at: number; rows: InvolvedPullRequest[] }> | null = null

  private searchElsewhere(organizations: string[], bitbucketRepositories: string[]) {
    this.searchingElsewhere ??= listInvolvedElsewhere(organizations, bitbucketRepositories)
      .then((rows) => (this.elsewhere = { at: Date.now(), rows }))
      .finally(() => (this.searchingElsewhere = null))
    return this.searchingElsewhere
  }

  /**
   * Open pull requests that involve the person in repositories no project holds, one search per GitHub account (read
   * through the first signed-in checkout of that account), so the page also shows their work and the reviews asked of
   * them elsewhere. A failed search leaves the page as it is.
   */
  private async involvedElsewhere(
    listed: RepositoryPullRequests[],
    repositories: { repo: { id: string; root: string } }[],
    seen: Set<string>,
    force: boolean,
    startedAt: number,
  ): Promise<RepositoryPullRequests[]> {
    const roots = new Map<string, string>()
    for (const entry of listed)
      if (
        (entry.service ?? 'github') === 'github' &&
        entry.availability === 'ready' &&
        !entry.error &&
        entry.viewer &&
        !roots.has(entry.viewer)
      ) {
        const root = repositories.find(({ repo }) => repo.id === entry.repoId)?.repo.root
        if (root) roots.set(entry.viewer, root)
      }
    const byRepository = new Map<string, RepositoryPullRequests>()
    const found = new Map<string, string>()
    // GitLab, Bitbucket and Azure DevOps need nothing from GitHub's searches, so they run beside them.
    const others = this.otherServices(listed, repositories, seen, force)
    // Each account's search runs at once; one searched since this refresh began (or still running) is not asked again.
    const now = Date.now()
    const searches = await Promise.all(
      [...roots.values()].map(async (root) => {
        const cached = this.involved.get(root)
        const retryAt = this.involvedRetryAt.get(root)
        if (!force && retryAt && now < retryAt) return cached ?? null
        if (cached && !(force && cached.at < startedAt) && now - cached.at < STALE) return cached
        return this.searchInvolved(root).then(
          (result) => {
            this.elsewhereFailures.worked(root)
            return result
          },
          (error: unknown) => {
            this.elsewhereFailures.failed(root, error)
            return cached ?? null
          },
        )
      }),
    )
    for (const [index, root] of [...roots.values()].entries()) {
      const cached = searches[index]
      if (!cached) continue
      for (const { viewer, repository, pr } of cached.rows) {
        // The first account to find a repository is the one its rows were listed as.
        if (!found.has(repository.toLowerCase())) found.set(repository.toLowerCase(), root)
        if (seen.has(pr.url)) continue
        seen.add(pr.url)
        const entry = byRepository.get(repository) ?? {
          projectId: '',
          projectName: repository,
          repoId: outsideRepoId(repository),
          repoName: repository,
          availability: 'ready' as const,
          service: 'github' as const,
          viewer,
          pullRequests: [],
          threads: {},
          local: {},
          outside: true,
        }
        entry.pullRequests.push(pr)
        byRepository.set(repository, entry)
      }
    }
    if (this.outsideRoots.size > 500) this.outsideRoots.clear()
    for (const [repository, root] of found) this.outsideRoots.set(repository, root)
    return [...byRepository.values(), ...(await others)]
  }

  /**
   * The same for GitLab, Bitbucket and Azure DevOps: each account is searched as a whole, so their pull requests list
   * even when no project here is on that service. Azure DevOps searches the organizations of the projects here too.
   */
  private async otherServices(
    listed: RepositoryPullRequests[],
    repositories: { repo: { id: string; root: string } }[],
    seen: Set<string>,
    force: boolean,
  ): Promise<RepositoryPullRequests[]> {
    if (!this.standIns) return []
    let search = this.elsewhere
    if (force || !search || Date.now() - search.at >= STALE) {
      const organizations = await Promise.all(
        listed
          .filter((entry) => entry.service === 'azure')
          .map(async (entry) => {
            const root = repositories.find(({ repo }) => repo.id === entry.repoId)?.repo.root
            return root ? ((await azureRepositoryOf(root))?.organization ?? null) : null
          }),
      )
      // Bitbucket is searched in the workspaces of the repositories Ramu knows when its token may not list them.
      const bitbucket = await Promise.all(
        listed
          .filter((entry) => entry.service === 'bitbucket')
          .map(async (entry) => {
            const root = repositories.find(({ repo }) => repo.id === entry.repoId)?.repo.root
            const repo = root ? await bitbucketRepositoryOf(root).catch(() => null) : null
            return repo ? `${repo.workspace}/${repo.slug}` : null
          }),
      )
      const outside = [...this.elsewhereRemotes.values()].flatMap((remote) => {
        const repo = parseBitbucketRemote(remote)
        return repo ? [`${repo.workspace}/${repo.slug}`] : []
      })
      try {
        search = await this.searchElsewhere(
          organizations.filter((name): name is string => !!name),
          [...bitbucket.filter((name): name is string => !!name), ...outside],
        )
        this.elsewhereFailures.worked('')
      } catch (error) {
        this.elsewhereFailures.failed('', error)
        return []
      }
    }
    const byRepository = new Map<string, RepositoryPullRequests>()
    for (const { service, origin, repository, remote, viewer, pr } of search.rows) {
      const repoId = outsideRepoId(repository, { service, origin })
      // An id this host could not take back (a path a service allows but Ramu refuses) is not listed.
      if (!outsidePlace(repoId)) continue
      if (this.elsewhereRemotes.size > 500) this.elsewhereRemotes.clear()
      this.elsewhereRemotes.set(repoId.toLowerCase(), remote)
      if (seen.has(pr.url)) continue
      seen.add(pr.url)
      const entry = byRepository.get(repoId) ?? {
        projectId: '',
        projectName: repository,
        repoId,
        repoName: repository,
        availability: 'ready' as const,
        service,
        viewer,
        pullRequests: [],
        threads: {},
        local: {},
        outside: true,
      }
      entry.pullRequests.push(pr)
      byRepository.set(repoId, entry)
    }
    return [...byRepository.values()]
  }

  /** The list for the Pull requests tab: the cached one when fresh, otherwise a new read. */
  async list(
    cwd: string,
    repoId: string,
    options: { includeClosed: boolean; force: boolean; maxAge?: number },
  ): Promise<PullRequestList> {
    const outside = outsideRepository(repoId)
    if (outside) return this.readOutside(repoId, outside, cwd, options)
    const entry = this.entries.get(repoId)
    const needsClosed = options.includeClosed && entry?.hasClosed === false
    if (!options.force && entry?.list && !needsClosed && Date.now() - entry.at < (options.maxAge ?? STALE))
      return entry.list
    return (await this.read(repoId, cwd)) ?? { availability: 'ready', viewer: null, pullRequests: [] }
  }

  /**
   * A repository in no project, read through `cwd`'s account with its merged and closed pull requests. No thread or
   * database branch belongs to it, so nothing is linked from the list.
   */
  private async readOutside(
    repoId: string,
    repository: string,
    cwd: string,
    options: { force: boolean; maxAge?: number },
  ): Promise<PullRequestList> {
    const entry = this.entries.get(repoId)
    if (!options.force && entry?.list && Date.now() - entry.at < (options.maxAge ?? STALE)) return entry.list
    let list: PullRequestList
    if (outsidePlace(repoId)) {
      // `cwd` is already the stand-in checkout the handler found for it.
      list = await listPullRequests(cwd, { includeClosed: true })
    } else list = await listRepositoryPullRequests(cwd, repository)
    this.entries.set(repoId, { at: Date.now(), list, checkedOut: null })
    return list
  }

  /** The viewer the last list of this repository was read as; null before a read. */
  viewer(repoId: string): string | null {
    return this.entries.get(repoId)?.list?.viewer ?? null
  }

  /** After a push, a merge or any change on the service, the next look should not wait for the timer. */
  invalidate(repoId: string): void {
    const entry = this.entries.get(repoId)
    if (entry) entry.at = 0
  }

  /**
   * The files were just read at `head`. The kept list can be minutes older, and its earlier head would make every app
   * offer "new commits" that loading could never clear, so its row takes this head and the next look reads it all.
   */
  sawHead(repoId: string, url: string, head: string): void {
    const entry = this.entries.get(repoId)
    if (!entry?.list) return
    const list = withPullRequestHead(entry.list, url, head)
    if (list === entry.list) return
    entry.list = list
    entry.at = 0
  }

  /**
   * Batches due GitHub repositories that share an origin and account into one GraphQL search per chunk (up to 50 repos),
   * populating the per-repository cache so `overview()` and `poll()` avoid N separate queries.
   */
  private async prefetchGithubBatches(
    targets: readonly { repoId: string; root: string }[],
    options: { includeClosed: boolean; force: boolean; maxAge: number },
  ): Promise<void> {
    if (typeof listGithubPullRequestsAcross !== 'function' || typeof forgeRemoteOf !== 'function') return
    const now = Date.now()
    const due = targets.filter(({ repoId }) => {
      const entry = this.entries.get(repoId)
      if (entry?.pending) return false
      if (!options.force && entry?.retryAt && now < entry.retryAt) return false
      const needsClosed = options.includeClosed && entry?.hasClosed === false
      if (!options.force && entry?.list && !needsClosed && now - entry.at < options.maxAge) return false
      return true
    })
    if (due.length < 2) return
    const groups = new Map<string, { repoId: string; root: string; slug: string }[]>()
    await Promise.all(
      due.map(async (item) => {
        const remote = await forgeRemoteOf(item.root).catch(() => null)
        if (!remote) return
        const account =
          typeof resolvedAccountChoice === 'function' ? await resolvedAccountChoice(item.root).catch(() => null) : null
        const key = `${remote.origin}\n${account ?? ''}`
        const group = groups.get(key) ?? []
        group.push({ ...item, slug: `${remote.owner}/${remote.repo}` })
        groups.set(key, group)
      }),
    )
    for (const group of groups.values()) {
      const uniqueSlugs = [...new Set(group.map((item) => item.slug.toLowerCase()))]
      if (uniqueSlugs.length < 2) continue
      for (let start = 0; start < group.length; start += GITHUB_BATCH_CHUNK) {
        const chunk = group.slice(start, start + GITHUB_BATCH_CHUNK)
        const slugs = [...new Set(chunk.map((item) => item.slug))]
        try {
          const lists = await listGithubPullRequestsAcross(chunk[0]!.root, slugs, {
            includeClosed: options.includeClosed,
          })
          const checkedOutMap = new Map(
            await Promise.all(
              chunk.map(async (item) => [item.repoId, await currentBranch(item.root).catch(() => null)] as const),
            ),
          )
          const readAt = Date.now()
          for (const item of chunk) {
            const list = lists.get(item.slug.toLowerCase())
            if (!list) continue
            const checkedOut = checkedOutMap.get(item.repoId) ?? null
            this.entries.set(item.repoId, {
              at: readAt,
              list,
              hasClosed: options.includeClosed,
              checkedOut,
              ...(list.availability === 'ready' ? {} : { retryAt: readAt + UNAVAILABLE_PAUSE }),
            })
            this.absorb(item.repoId, list, checkedOut)
          }
        } catch (error) {
          if (isRateLimitError(error)) {
            const retryAt = retryAtOf(error, RATE_LIMIT_PAUSE)
            const msg = error instanceof Error ? error.message : String(error)
            const at = Date.now()
            for (const item of chunk) {
              const existing = this.entries.get(item.repoId)
              this.entries.set(item.repoId, {
                at,
                list: existing?.list ?? null,
                hasClosed: existing?.hasClosed ?? false,
                checkedOut: existing?.checkedOut ?? null,
                retryAt,
                error: msg,
              })
            }
          }
          // Non-rate-limit batch errors fall through to individual repository reads.
        }
      }
    }
  }

  private read(repoId: string, cwd: string): Promise<PullRequestList | null> {
    const existing = this.entries.get(repoId)
    if (existing?.pending) return existing.pending
    const pending = (async () => {
      const checkedOut = await currentBranch(cwd).catch(() => null)
      try {
        const list = await listPullRequests(cwd, { includeClosed: true })
        this.entries.set(repoId, {
          at: Date.now(),
          list,
          hasClosed: true,
          checkedOut,
          ...(list.availability === 'ready' ? {} : { retryAt: Date.now() + UNAVAILABLE_PAUSE }),
        })
        this.absorb(repoId, list, checkedOut)
        return list
      } catch (error) {
        const limited = isRateLimitError(error)
        const retryAt = retryAtOf(error, limited ? RATE_LIMIT_PAUSE : STALE)
        this.entries.set(repoId, {
          at: Date.now(),
          list: existing?.list ?? null,
          hasClosed: existing?.hasClosed ?? false,
          checkedOut,
          retryAt,
          error: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    })()
    this.entries.set(repoId, { ...(existing ?? { at: 0, list: null, checkedOut: null }), pending })
    return pending.finally(() => {
      const entry = this.entries.get(repoId)
      if (entry?.pending === pending) delete entry.pending
    })
  }

  /**
   * Links threads to pull requests of their branch and refreshes every linked snapshot. A worktree thread owns its
   * branch; in the shared checkout only the most recently active thread takes the checked-out branch's pull request,
   * so older threads there do not all claim it.
   */
  /** Told every list read for a repository, such as to keep a database branch per open pull request. */
  onList: ((repoId: string, list: PullRequestList) => void) | null = null

  private absorb(repoId: string, list: PullRequestList, checkedOut: string | null): void {
    if (list.availability !== 'ready') return
    this.onList?.(repoId, list)
    const byUrl = new Map(list.pullRequests.map((pr) => [pr.url, pr]))
    const byBranch = new Map<string, PullRequestSummary>()
    for (const pr of [...list.pullRequests].sort((a, b) => a.updatedAt - b.updatedAt))
      if (
        !pr.fork &&
        (!byBranch.has(pr.headBranch) || pr.state === 'open' || byBranch.get(pr.headBranch)!.state !== 'open')
      )
        byBranch.set(pr.headBranch, pr)
    const all = this.links()
    const next: Record<string, Link[]> = {}
    for (const [taskId, links] of Object.entries(all))
      next[taskId] = links.map((entry) => {
        const pr = entry.repoId === repoId ? byUrl.get(entry.url) : undefined
        return pr ? { ...entry, snapshot: snapshotOf(pr, entry.snapshot) } : entry
      })
    const tasks = this.workspace.listTasks().filter((task) => task.status !== 'archived')
    let shared: { task: Task; pr: PullRequestSummary } | null = null
    for (const task of tasks) {
      let binding: RepositoryBinding | undefined
      try {
        binding = this.workspace.listBindings(task.id).find((entry) => entry.repoId === repoId && !entry.folderOnly)
      } catch {
        continue
      }
      if (!binding) continue
      if (binding.mode === 'worktree') {
        const pr = binding.taskBranch ? byBranch.get(binding.taskBranch) : undefined
        if (pr && !this.dismissed(task.id, pr.url)) next[task.id] = withLink(next[task.id], repoId, pr)
        continue
      }
      const pr = checkedOut ? byBranch.get(checkedOut) : undefined
      // Only a thread active since the pull request last changed hands can be the one working on it.
      if (pr && !this.dismissed(task.id, pr.url) && (!shared || task.lastActiveAt > shared.task.lastActiveAt))
        shared = { task, pr }
    }
    const url = shared?.pr.url
    if (shared && !Object.values(next).some((links) => links.some((entry) => entry.url === url)))
      next[shared.task.id] = withLink(next[shared.task.id], repoId, shared.pr)
    if (this.saveLinks(next)) this.changed()
    for (const [taskId, links] of Object.entries(next))
      if (links.some((entry) => entry.repoId === repoId)) this.tell(taskId, links)
  }

  /** Forget links of deleted threads. */
  forget(taskId: string): void {
    const unlinked = this.unlinked()
    if (unlinked[taskId]) {
      const { [taskId]: _gone, ...keep } = unlinked
      this.saveUnlinked(keep)
    }
    const all = this.links()
    if (!all[taskId]) return
    const { [taskId]: _removed, ...rest } = all
    this.saveLinks(rest)
  }

  /**
   * A live update came for these repository roots (`''`: any): their lists fall due at once, so the next look reads them instead of
   * waiting out their few minutes. A pause after a rate limit still holds.
   */
  repositoriesChanged(roots: Iterable<string>): Promise<void> {
    const wanted = new Set(roots)
    for (const [repoId, root] of this.liveRepos(Date.now()))
      if (wanted.has(root) || wanted.has('')) {
        const entry = this.entries.get(repoId)
        if (entry && !entry.pending) this.entries.set(repoId, { ...entry, at: 0 })
      }
    return this.tick()
  }

  tick(): Promise<void> {
    if (this.stopping || this.running) return this.running ?? Promise.resolve()
    this.running = this.poll().finally(() => {
      this.running = null
    })
    return this.running
  }

  /**
   * The repositories live threads work in, read again at most once a minute: the list only matters when an entry falls
   * due, every few minutes, and reading it walks every thread's checkouts and checks each on disk.
   */
  private repoList: { at: number; repos: Map<string, string> } | null = null
  private liveRepos(now: number): Map<string, string> {
    if (this.repoList && now - this.repoList.at < 60_000) return this.repoList.repos
    const repos = new Map<string, string>()
    for (const task of this.workspace.listTaskBasics()) {
      if (task.status === 'archived') continue
      try {
        for (const binding of this.workspace.listBindings(task.id))
          if (!binding.folderOnly && !binding.notGit && binding.setupState === 'ready' && !repos.has(binding.repoId))
            repos.set(binding.repoId, this.workspace.getRepository(binding.repoId).root)
      } catch {
        // A thread whose project or worktree is gone has nothing to look up.
      }
    }
    this.repoList = { at: now, repos }
    return repos
  }

  private async poll(): Promise<void> {
    const now = Date.now()
    const repos = this.liveRepos(now)
    const stale = this.watched() ? STALE : UNWATCHED_STALE
    const due = [...repos].filter(([repoId, root]) => {
      const entry = this.entries.get(repoId)
      const fresh = entry && now - entry.at < (this.liveRoot(root) ? Math.max(stale, LIVE_STALE) : stale)
      return !(entry?.pending || fresh || (entry?.retryAt && now < entry.retryAt))
    })
    // Batch due GitHub repositories into one GraphQL search (open PRs only) before reading any remaining ones.
    await this.prefetchGithubBatches(
      due.map(([repoId, root]) => ({ repoId, root })),
      { includeClosed: false, force: false, maxAge: stale },
    )
    const remaining = due.filter(([repoId, root]) => {
      const entry = this.entries.get(repoId)
      const fresh = entry && Date.now() - entry.at < (this.liveRoot(root) ? Math.max(stale, LIVE_STALE) : stale)
      return !(entry?.pending || fresh || (entry?.retryAt && Date.now() < entry.retryAt))
    })
    await eachLimited(remaining, OVERVIEW_READS, async ([repoId, root]) => {
      if (this.stopping) return
      await this.read(repoId, root).then(
        () => this.listFailures.worked(root),
        (error: unknown) => this.listFailures.failed(root, error),
      )
    })
  }

  async stop(): Promise<void> {
    this.stopping = true
    await this.running
  }
}

function viewerReviewOf(review: PullRequestViewerReview | undefined): Link['snapshot']['viewerReview'] | undefined {
  if (!review) return undefined
  return {
    verdict: review.verdict,
    current: review.current,
    ...(review.reviewedAt !== undefined ? { reviewedAt: review.reviewedAt } : {}),
    ...(review.latestCommitAt !== undefined ? { latestCommitAt: review.latestCommitAt } : {}),
  }
}

/** What a look found, with the approvals the look before had and this one lost named on what it waits for. */
function snapshotOf(pr: PullRequestSummary, previous?: Link['snapshot']): Link['snapshot'] {
  const dismissed = dismissedApprovals(
    { approvedBy: previous?.approvedBy, dismissed: previous?.waiting?.dismissed },
    pr,
  )
  const waiting = pr.waiting && dismissed.length ? { ...pr.waiting, dismissed } : pr.waiting
  const role: PullRequestRole = pr.group === 'mine' ? 'author' : 'reviewer'
  const headCommit = pr.headCommit ?? previous?.headCommit
  const viewerReview = viewerReviewOf(pr.viewerReview)
  const forgeNewer =
    !!viewerReview?.reviewedAt && previous?.reviewedAt !== undefined && viewerReview.reviewedAt > previous.reviewedAt
  return {
    title: pr.title,
    state: pr.state,
    draft: pr.draft,
    checks: pr.checks,
    reviewDecision: pr.reviewDecision,
    mergeable: pr.mergeable,
    openThreads: pr.openThreads,
    role,
    ...(headCommit ? { headCommit } : {}),
    ...(viewerReview ? { viewerReview } : {}),
    ...(!forgeNewer && previous?.reviewedCommit ? { reviewedCommit: previous.reviewedCommit } : {}),
    ...(!forgeNewer && previous?.reviewedVerdict ? { reviewedVerdict: previous.reviewedVerdict } : {}),
    ...(!forgeNewer && previous?.reviewedAt !== undefined ? { reviewedAt: previous.reviewedAt } : {}),
    ...(waiting ? { waiting } : {}),
    ...(pr.approvedBy ? { approvedBy: pr.approvedBy } : {}),
  }
}

function withLink(links: Link[] | undefined, repoId: string, pr: PullRequestSummary): Link[] {
  const rest = (links ?? []).filter((entry) => entry.url !== pr.url)
  const previous = (links ?? []).find((entry) => entry.url === pr.url)?.snapshot
  return [...rest, { repoId, url: pr.url, number: pr.number, snapshot: snapshotOf(pr, previous) }]
}
