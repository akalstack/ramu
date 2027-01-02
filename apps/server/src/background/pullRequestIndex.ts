import { setImmediate as nextTurn } from 'node:timers/promises'
import { RepeatedFailures } from './repeatedFailures'
import { eachLimited, limiter } from '../eachLimited'
import { FollowedReads, PartialRead } from './partialRead'
import type {
  ForgeService,
  PullRequestAnswers,
  MergeWait,
  PullRequestDraftBatch,
  PullRequestList,
  PullRequestListsPart,
  PullRequestPage,
  PullRequestPageRequest,
  PullRequestReviewFacts,
  PullRequestRole,
  PullRequestSummary,
  PullRequestThread,
  PullRequestViewerReview,
  PullRequestWaiting,
  RepositoryBinding,
  RepositoryPullRequests,
  ReviewVerdict,
  Task,
  TaskPullRequest,
} from '@ramu/shared/types'
import { existsSync } from 'node:fs'
import { reviewAnswers, reviewTurn } from '@ramu/shared/pullRequestAnswers'
import { draftsReady, unsentReplies } from '@ramu/shared/pullRequestRoles'
import { taskPullRequestOf } from '@ramu/shared/pullRequestState'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { NO_PROJECT } from '@ramu/shared/types'
import {
  dismissedApprovals,
  outsidePlace,
  outsideRepoId,
  outsideRepository,
  pullRequestReviewStage,
  pullRequestStage,
  withNewerRead,
  withPullRequestHead,
} from '@ramu/shared/pullRequests'
import type { Workspace } from '../workspace/workspace'
import type { ConflictWorker } from '@ramu/shared/pullRequestConflicts'
import type { AgentService } from '../agent'
import {
  ForgeError,
  forgeRemoteOf,
  listGithubPullRequestsAcross,
  listInvolvedElsewhere,
  listInvolvedPullRequests,
  listPullRequests,
  onePullRequest,
  listRepositoryPullRequests,
  pullRequestPage,
  resolvedAccountChoice,
  reviewThreads,
  serviceOf,
} from '../workspace/forge'
import type { InvolvedPullRequest } from '../workspace/forge/adapter'
import { bitbucketRepositoryOf, parseBitbucketRemote } from '../workspace/forge/bitbucket'
import { azureRepositoryOf, parseAzureRemote } from '../workspace/forge/azure'
import { publishRemoteUrl } from '../workspace/forge/github'
import { standInCheckout } from '../workspace/forge/standIn'
import { currentBranch } from '../workspace/git'

const LINKS_KEY = 'pull-request-links'
/** Pull requests removed from a thread by hand, per thread, so the branch match does not link them back. */
const UNLINKED_KEY = 'pull-request-unlinked'
/** Whose turn each open pull request's conversations are, as its threads last said. */
const ANSWERS_KEY = 'pull-request-answers'
const ANSWERS_KEPT = 500
/** Pull requests whose last read is remembered: every open one on a busy host, many times over. */
const LATEST_KEPT = 5_000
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
    | 'title'
    | 'state'
    | 'draft'
    | 'checks'
    | 'reviewDecision'
    | 'mergeable'
    | 'merging'
    | 'openThreads'
    | 'waiting'
    | 'approvedBy'
    | 'changesRequestedBy'
    | 'changesRequestedAt'
    | 'checksCancelled'
    | 'answers'
  > & {
    /** When its service last changed it; absent on links kept from before it was. */
    updatedAt?: number
    role?: PullRequestRole
    headCommit?: string
    viewerReview?: Pick<PullRequestViewerReview, 'verdict' | 'current' | 'reviewedAt' | 'latestCommitAt'>
    reviewedCommit?: string
    reviewedVerdict?: ReviewVerdict
    reviewedAt?: number
  }
}

/** What one read of a pull request's threads said; `at` is when the read began. */
interface KeptAnswers {
  at: number
  answers: PullRequestAnswers
  openThreads: number | null
}

interface Entry {
  at: number
  list: PullRequestList | null
  /** Whether `list` already includes recently merged and closed pull requests. */
  hasClosed?: boolean
  /** The branch the repository's own checkout had out at that look, for current-checkout threads. */
  checkedOut: string | null
  pending?: { includeClosed: boolean; list: Promise<PullRequestList> }
  retryAt?: number
  error?: string
}

type InvolvedRows = Awaited<ReturnType<typeof listInvolvedPullRequests>>

/** What the search of one GitHub account found, and the checkout it signed in through. */
interface AccountSearch {
  root: string
  rows: InvolvedRows
}

/** One reading of the page: the whole of it, and its repositories as each settles. */
interface RunningOverview {
  done: Promise<RepositoryPullRequests[]>
  parts: PartialRead<RepositoryPullRequests>
}

/** The searches for pull requests elsewhere that run beside one reading of the page, one per GitHub account. */
class ElsewhereRead {
  /** Told what each account's search found, as it answers. */
  found: (search: AccountSearch) => void = () => {}
  private readonly running = new Map<string, Promise<AccountSearch | null>>()

  constructor(
    private readonly ask: (root: string) => Promise<InvolvedRows | null>,
    readonly others: Promise<InvolvedPullRequest[]>,
  ) {}

  search(viewer: string, root: string): void {
    if (this.running.has(viewer)) return
    const search = this.ask(root).then((rows) => (rows ? { root, rows } : null))
    this.running.set(viewer, search)
    void search.then((result) => result && this.found(result))
  }

  /** Every search of these accounts, once all have answered. */
  async searches(viewers: ReadonlySet<string | null>): Promise<AccountSearch[]> {
    const wanted = [...this.running].filter(([viewer]) => viewers.has(viewer)).map(([, search]) => search)
    return (await Promise.all(wanted)).filter((search) => search !== null)
  }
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
  /** Supplied by the merge service: whether Ramu itself holds a pull request's merge, or stopped holding it. */
  /** Set by the server: the thread resolving a pull request's conflicts now. */
  resolvingConflicts: (url: string, pr: { headCommit?: string }) => ConflictWorker | null = () => null
  /** Set by the server: whether a thread or a re-run is at a pull request's conflicts or failed checks now. */
  handled: (pr: Pick<PullRequestSummary, 'url' | 'headCommit' | 'checks' | 'mergeable'>) => boolean = () => false
  heldMerge: (url: string) => Pick<MergeWait, 'state' | 'hold'> | null = () => null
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
  /** The threads on each pull request, worked out once per change of the links. */
  private byUrl: { from: Record<string, Link[]>; threads: Map<string, string[]> } | null = null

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
  dismissed(taskId: string, url: string): boolean {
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

  private answersCache: Record<string, KeptAnswers> | null = null

  private keptAnswers(): Record<string, KeptAnswers> {
    this.answersCache ??= this.workspace.getAppState<Record<string, KeptAnswers>>(ANSWERS_KEY, {})
    return this.answersCache
  }

  private keepAnswers(changes: Record<string, KeptAnswers | null>): void {
    if (!Object.keys(changes).length) return
    const next: Record<string, KeptAnswers> = {}
    const all = Object.entries({ ...this.keptAnswers(), ...changes })
    const kept = all.flatMap(([url, entry]) => (entry ? [[url, entry] as const] : []))
    for (const [url, entry] of kept.sort((a, b) => b[1].at - a[1].at).slice(0, ANSWERS_KEPT)) next[url] = entry
    this.workspace.setAppState(ANSWERS_KEY, next)
    this.answersCache = next
  }

  /**
   * A list row with whose turn its conversations are. A list that began before the threads were last read is the older
   * word. One that does not read threads (GitHub's) keeps what they said until someone else reviews after it: then
   * nothing is known until the threads are read again.
   */
  withAnswers(pr: PullRequestSummary, readAt: number): PullRequestSummary {
    const kept = this.keptAnswers()[pr.url]
    if (!kept || pr.state !== 'open') return pr
    if (kept.at >= readAt) return { ...pr, answers: kept.answers, openThreads: kept.openThreads }
    if (pr.answers || (pr.lastReviewAt !== undefined && pr.lastReviewAt > kept.at)) return pr
    return { ...pr, answers: kept.answers }
  }

  private answeredList<L extends { viewer: string | null; pullRequests: PullRequestSummary[] }>(
    list: L,
    readAt: number,
  ): L {
    return {
      ...list,
      pullRequests: list.pullRequests.map((pr) => this.withAnswers(this.newest(pr, readAt, list.viewer), readAt)),
    }
  }

  /**
   * Each pull request as its service last gave it, by the moment that read began. Several lists hold the same one (its
   * repository's, an account's search, a thread's link) and each is read at its own pace, so without this one of them
   * says what another already knows is over.
   */
  private readonly latest = new Map<string, { at: number; viewer: string | null; pr: PullRequestSummary }>()

  /** A row from a read that began at `readAt`, or what a later read said of it. */
  private newest(pr: PullRequestSummary, readAt: number, viewer: string | null): PullRequestSummary {
    const later = this.latest.get(pr.url)
    return later && later.at > readAt ? withNewerRead(pr, later.pr, later.viewer === viewer) : pr
  }

  /**
   * What a read that began at `at` said, given to every other place that still holds an older answer: each list that
   * has the pull request and each thread linked to it. Asks no service. Returns whether anything changed.
   */
  private sawRows(rows: readonly PullRequestSummary[], at: number, viewer: string | null, from?: string): boolean {
    const fresh = new Map<string, PullRequestSummary>()
    for (const pr of rows) {
      if ((this.latest.get(pr.url)?.at ?? -1) >= at) continue
      this.latest.delete(pr.url)
      this.latest.set(pr.url, { at, viewer, pr })
      fresh.set(pr.url, pr)
    }
    for (const url of this.latest.keys()) {
      if (this.latest.size <= LATEST_KEPT) break
      this.latest.delete(url)
    }
    if (!fresh.size) return false
    let moved = false
    const taken = (held: PullRequestSummary, as: string | null) => {
      const read = fresh.get(held.url)
      if (!read || read === held) return held
      const next = this.withAnswers(withNewerRead(held, read, as === viewer), at)
      if (isDeepStrictEqual(next, held)) return held
      moved = true
      return next
    }
    for (const [repoId, entry] of this.entries) {
      const { list } = entry
      if (repoId === from || !list?.pullRequests.some((pr) => fresh.has(pr.url))) continue
      entry.list = { ...list, pullRequests: list.pullRequests.map((pr) => taken(pr, list.viewer)) }
    }
    const searches: { rows: { viewer: string | null; pr: PullRequestSummary }[] }[] = [
      ...this.involved.values(),
      ...(this.elsewhere ? [this.elsewhere] : []),
    ]
    for (const search of searches) for (const row of search.rows) row.pr = taken(row.pr, row.viewer)
    const links = Object.fromEntries(
      Object.entries(this.links()).map(([taskId, linked]) => [
        taskId,
        linked.map((entry) => {
          const pr = entry.repoId === from ? undefined : fresh.get(entry.url)
          return pr ? { ...entry, snapshot: snapshotOf(this.withAnswers(pr, at), entry.snapshot) } : entry
        }),
      ]),
    )
    if (this.saveLinks(links)) {
      moved = true
      this.changed()
    }
    return moved
  }

  /** Reads one pull request again after a change on its service, and tells the apps when that changed its row. */
  async reread(cwd: string, url: string): Promise<void> {
    const at = Date.now()
    try {
      const { pullRequests, viewer } = await onePullRequest(cwd, url)
      if (this.sawRows(pullRequests, at, viewer)) this.onAnnounced?.()
    } catch {
      // The next look reads it.
    }
  }

  /** Keeps what a list said of pull requests here, for a later list that could not read their threads. */
  private keepListed(pullRequests: readonly PullRequestSummary[], readAt: number): void {
    const kept = this.keptAnswers()
    const changes: Record<string, KeptAnswers | null> = {}
    for (const pr of pullRequests) {
      const before = kept[pr.url]
      if (pr.state !== 'open') {
        if (before) changes[pr.url] = null
      } else if (pr.answers && (pr.group === 'mine' || this.threadsFor(pr.url).length)) {
        if (before && (before.at >= readAt || JSON.stringify(before.answers) === JSON.stringify(pr.answers))) continue
        changes[pr.url] = { at: readAt, answers: pr.answers, openThreads: pr.openThreads }
      }
    }
    this.keepAnswers(changes)
  }

  /** Who opened a pull request, from its list, or the account in use for a thread's own; undefined when not known yet. */
  private authorOf(repoId: string, url: string): string | null | undefined {
    const listed = this.known().find((entry) => entry.pr.url === url)?.pr
    if (listed) return listed.author
    const own = Object.values(this.links()).some((links) =>
      links.some((entry) => entry.url === url && entry.snapshot.role === 'author'),
    )
    return (own && this.viewer(repoId)) || undefined
  }

  /**
   * The threads of a pull request as they stand now, read since `at` or changed by replies Ramu just sent. Every row of
   * it says whose turn it is at once, with no wait for the next list.
   */
  sawThreads(
    repoId: string,
    url: string,
    threads: readonly PullRequestThread[],
    at: number,
    author = this.authorOf(repoId, url),
  ): void {
    if (author === undefined) return
    if ((this.keptAnswers()[url]?.at ?? 0) > at) return
    const answers = reviewAnswers(threads, author)
    // As the lists count them: a comment with no thread of its own is never resolved, so it is not an open one.
    const openThreads = threads.filter((thread) => !thread.resolved && (thread.path || thread.resolvable)).length
    this.keepAnswers({ [url]: { at, answers, openThreads } })
    const stale = (pr: Pick<PullRequestSummary, 'state' | 'openThreads' | 'answers'>) =>
      pr.state === 'open' && (pr.openThreads !== openThreads || JSON.stringify(pr.answers) !== JSON.stringify(answers))
    let moved = false
    for (const entry of this.entries.values())
      if (entry.list?.pullRequests.some((pr) => pr.url === url && stale(pr))) {
        moved = true
        entry.list = {
          ...entry.list,
          pullRequests: entry.list.pullRequests.map((pr) => (pr.url === url ? { ...pr, answers, openThreads } : pr)),
        }
      }
    const links = Object.fromEntries(
      Object.entries(this.links()).map(([taskId, linked]) => [
        taskId,
        linked.map((entry) =>
          entry.url === url && stale(entry.snapshot)
            ? { ...entry, snapshot: { ...entry.snapshot, answers, openThreads } }
            : entry,
        ),
      ]),
    )
    if (this.saveLinks(links) || moved) this.changed()
  }

  /** Reads a pull request's threads again after something was written in them from outside its page. */
  async rereadThreads(repoId: string, cwd: string, url: string): Promise<void> {
    const at = Date.now()
    try {
      this.sawThreads(repoId, url, await reviewThreads(cwd, url), at)
    } catch {
      // The next list or view of it reads them.
    }
  }

  /** Where a pull request's review stands as last read, for a view that read the pull request alone. */
  reviewOf(url: string): PullRequestReviewFacts | undefined {
    const pr =
      this.known().find((entry) => entry.pr.url === url)?.pr ??
      Object.values(this.links())
        .flat()
        .find((entry) => entry.url === url)?.snapshot
    if (!pr) return undefined
    return {
      reviewDecision: pr.reviewDecision,
      openThreads: pr.openThreads,
      ...(pr.answers ? { answers: pr.answers } : {}),
      ...(pr.changesRequestedAt ? { changesRequestedAt: pr.changesRequestedAt } : {}),
      ...(pr.changesRequestedBy ? { changesRequestedBy: pr.changesRequestedBy } : {}),
    }
  }

  /** Every pull request linked to a thread, newest link last, as its rows show them. */
  linksOf(task: Pick<Task, 'id'>): TaskPullRequest[] {
    const linked = this.links()[task.id] ?? []
    // The review drafts are saved as one value: read once for all of a thread's links, not again for each.
    const drafts = linked.length ? this.drafts() : []
    return linked.map((entry) => this.rowOf(task, entry, drafts))
  }

  /** A thread's links as they are kept, without the work of a row, for a list that shows only some of them. */
  linkedOf(taskId: string) {
    return (this.links()[taskId] ?? []).map(({ url, number, snapshot: { title, state, checks, updatedAt } }) => ({
      url,
      number,
      title,
      state,
      checks,
      updatedAt,
    }))
  }

  private rowOf(task: Pick<Task, 'id'>, entry: Link, drafts = this.drafts()): TaskPullRequest {
    const { draftsReady, agentWorking, prepared, hasReviewDraft } = this.localState(entry.url, [task.id], drafts)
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
    const stage = pullRequestStage(entry.snapshot, { draftsReady, agentWorking })
    const replied = role !== 'reviewer' && stage === 'review-required' ? reviewTurn(entry.snapshot).waitingOn : null
    const held = entry.snapshot.state === 'open' ? this.heldMerge(entry.url) : null
    const merging =
      entry.snapshot.state !== 'open'
        ? undefined
        : (entry.snapshot.merging ??
          (held?.state === 'waiting' ? ('auto' as const) : held?.state === 'failed' ? ('refused' as const) : undefined))
    const hold = held?.state === 'waiting' ? held.hold : undefined
    const resolving = stage === 'conflicts' ? this.resolvingConflicts(entry.url, entry.snapshot) : null
    return {
      repoId: entry.repoId,
      number: entry.number,
      title: entry.snapshot.title,
      url: entry.url,
      state: entry.snapshot.state,
      draft: entry.snapshot.draft,
      stage,
      ...(entry.snapshot.checks ? { checks: entry.snapshot.checks } : {}),
      ...(entry.snapshot.checksCancelled ? { checksCancelled: true } : {}),
      ...(role ? { role } : {}),
      ...(reviewStage ? { reviewStage } : {}),
      ...(draftsReady && prepared ? { prepared } : {}),
      ...(role !== 'reviewer' && entry.snapshot.waiting ? { waiting: entry.snapshot.waiting } : {}),
      ...(replied ? { replied } : {}),
      ...(merging ? { merging } : {}),
      ...(hold
        ? {
            onHold: {
              reason: hold.reason,
              ...(hold.worker ? { worker: hold.worker } : {}),
              ...(hold.others ? { others: true } : {}),
            },
          }
        : {}),
      ...(resolving ? { resolving } : {}),
    }
  }

  /** A thread's merged pull requests in one repository, with the head each had; the one its row would show is last. */
  mergedOf(taskId: string, repoId: string): { url: string; number: number; headCommit?: string }[] {
    return (this.links()[taskId] ?? []).flatMap(({ url, number, snapshot: { state, headCommit }, ...entry }) =>
      entry.repoId === repoId && state === 'merged' ? [{ url, number, ...(headCommit ? { headCommit } : {}) }] : [],
    )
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
      ...((pr.merging ?? previous?.snapshot.merging) ? { merging: pr.merging ?? previous?.snapshot.merging } : {}),
      openThreads: pr.openThreads ?? previous?.snapshot.openThreads ?? null,
      // A look that does not say (a watch reads less than the list) keeps what the list last said.
      ...((pr.waiting ?? previous?.snapshot.waiting) ? { waiting: pr.waiting ?? previous?.snapshot.waiting } : {}),
      ...(previous?.snapshot.approvedBy ? { approvedBy: previous.snapshot.approvedBy } : {}),
      ...reviewSnapshot(previous?.snapshot ?? known ?? {}),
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
    if (!previous) this.onAnnounced?.()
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
    const links = this.links()
    if (this.byUrl?.from !== links) {
      const threads = new Map<string, string[]>()
      for (const [taskId, entries] of Object.entries(links))
        for (const linked of new Set(entries.map((entry) => entry.url)))
          threads.set(linked, [...(threads.get(linked) ?? []), taskId])
      this.byUrl = { from: links, threads }
    }
    return this.byUrl.threads.get(url) ?? []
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
    batches = this.drafts(),
  ): {
    draftsReady: boolean
    agentWorking: boolean
    prepared?: TaskPullRequest['prepared']
    hasReviewDraft: boolean
  } {
    const batch = batches.find((entry) => entry.url === url)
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
    return this.startOverview(options).done
  }

  /**
   * The same page as it arrives: each part has the repositories that settled since the part `after` names, so a slow
   * or signed-out one holds up no other. The first part names every repository, with what was kept of those still
   * being read.
   */
  async overviewPart(options: {
    includeClosed: boolean
    force: boolean
    after: string | null
  }): Promise<PullRequestListsPart> {
    const followed = options.after === null ? null : this.followed.find(options.after)
    // A part from before a restart starts over; the person asked for no new refresh.
    const { read, revision } = followed ?? {
      read: this.startOverview({ ...options, force: options.force && options.after === null }).parts,
      revision: 0,
    }
    const { order, entries, next } = await read.part(revision)
    return { order, repositories: entries, next }
  }

  private startOverview(options: { includeClosed: boolean; force: boolean }): RunningOverview {
    // Every window and phone polls this page: those asking while it is read share the reading, and one that does not
    // ask for a refresh takes a refresh under way too.
    const key = (force: boolean) => `${options.includeClosed}|${force}`
    const running = this.overviews.get(key(true)) ?? (options.force ? undefined : this.overviews.get(key(false)))
    if (running) return running
    const parts = new PartialRead<RepositoryPullRequests>((entry) => entry.repoId)
    const done = this.readOverview(options, parts)
      .then(
        (all) => {
          parts.finish(all)
          return all
        },
        (error: unknown) => {
          parts.fail(error)
          throw error
        },
      )
      .finally(() => {
        if (this.overviews.get(key(options.force)) === reading) this.overviews.delete(key(options.force))
      })
    const reading: RunningOverview = { done, parts }
    this.overviews.set(key(options.force), reading)
    this.followed.add(parts, done)
    return reading
  }
  private readonly overviews = new Map<string, RunningOverview>()
  private readonly followed = new FollowedReads<RepositoryPullRequests>()

  private async readOverview(
    options: { includeClosed: boolean; force: boolean },
    parts: PartialRead<RepositoryPullRequests>,
  ): Promise<RepositoryPullRequests[]> {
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
    const entryOf = (
      { project, repo }: (typeof repositories)[number],
      list: PullRequestList | null | undefined,
      rest: Partial<RepositoryPullRequests> = {},
    ): RepositoryPullRequests => ({
      projectId: project.id,
      projectName: project.name,
      repoId: repo.id,
      repoName: repo.name,
      ...(this.services.has(repo.id) ? { service: this.services.get(repo.id)! } : {}),
      ...(list ?? { availability: 'ready', viewer: null, pullRequests: [] }),
      ...this.annotate(list?.pullRequests ?? [], titles),
      ...rest,
    })
    for (const place of repositories)
      parts.set(entryOf(place, this.entries.get(place.repo.id)?.list, { reading: true }))

    // The searches for pull requests elsewhere run beside the repositories. GitHub's go through the checkouts they used
    // last time; an account seen for the first time is searched as soon as one of its repositories has answered.
    const elsewhere = options.includeClosed
      ? null
      : new ElsewhereRead(
          (root) => this.involvedBy(root, options.force),
          this.otherServices(repositories, options.force),
        )
    if (elsewhere) {
      const own = Promise.all(repositories.map(({ repo }) => remotePlaceOf(repo.root))).then(
        (places) => new Set(places.map((place) => place.key)),
      )
      const show = async (rows: RepositoryPullRequests[]) => {
        // What a project here holds is listed by that project, which may still be being read.
        const places = await own
        for (const entry of rows) if (!places.has(this.placeKeyOf(entry))) parts.set(entry)
      }
      elsewhere.found = (search) => void show(this.outsideGithub([search], new Set()))
      void elsewhere.others.then((rows) => show(this.outsideOthers(rows, new Set())))
      const here = new Set(repositories.map(({ repo }) => repo.root))
      for (const [viewer, root] of this.accountRoots) if (here.has(root)) elsewhere.search(viewer, root)
    }

    // Batch stale GitHub repositories on the same host and account into one GraphQL search.
    const batches = await this.githubBatches(
      repositories.map(({ repo }) => ({ repoId: repo.id, root: repo.root })),
      { includeClosed: options.includeClosed, force: options.force, maxAge: STALE },
    )
    // A few reads at once per server, so one that is slow to answer never holds the places of the others.
    const gates = new Map<string, ReturnType<typeof limiter>>()
    const gateOf = async (root: string) => {
      const server = (await remotePlaceOf(root)).host
      const gate = gates.get(server) ?? limiter(OVERVIEW_READS)
      gates.set(server, gate)
      return gate
    }
    const read = async (place: (typeof repositories)[number], batched: boolean): Promise<RepositoryPullRequests> => {
      const { repo } = place
      // Known before its first list, so a failed read names the right service too.
      const service = await serviceOf(repo.root).catch(() => null)
      if (service) this.services.set(repo.id, service)
      const entry = this.entries.get(repo.id)
      const now = Date.now()
      // What its batch has just answered, a refused one included, is not asked again.
      const force = options.force && !batched
      if (!force && entry?.retryAt && now < entry.retryAt && entry.error)
        return entryOf(place, entry.list, { error: entry.error, retryAt: entry.retryAt })
      try {
        // The page refreshes on its own timer and on request; a list the background look read recently is current
        // enough.
        return entryOf(
          place,
          await this.list(repo.root, repo.id, {
            ...options,
            force,
            maxAge: STALE,
            onRows: (list) => parts.set(entryOf(place, list, { reading: true })),
          }),
        )
      } catch (error) {
        const cached = this.entries.get(repo.id)
        const retryAt =
          error instanceof ForgeError && error.retryAt && error.retryAt > Date.now()
            ? error.retryAt
            : cached?.retryAt && cached.retryAt > Date.now()
              ? cached.retryAt
              : undefined
        return entryOf(place, cached?.list, {
          error: error instanceof Error ? error.message : String(error),
          ...(retryAt ? { retryAt } : {}),
        })
      }
    }
    await Promise.all(
      repositories.map(async (place, position) => {
        const batched = (await batches.get(place.repo.id)) ?? false
        const gate = await gateOf(place.repo.root)
        const entry = await gate(() => read(place, batched))
        results[position] = entry
        parts.set(entry)
        if (entry.service === 'github' && entry.availability === 'ready' && !entry.error && entry.viewer) {
          this.accountRoots.set(entry.viewer, place.repo.root)
          elsewhere?.search(entry.viewer, place.repo.root)
        }
      }),
    )
    const seen = new Set<string>()
    const listed = results.map((entry) => {
      // Another read may have said something newer of a row while the rest of the page was still being read.
      const now = entry.error ? undefined : this.entries.get(entry.repoId)?.list?.pullRequests
      const newer = new Map(now?.map((pr) => [pr.url, pr]))
      const pullRequests = entry.pullRequests.filter((pr) => !seen.has(pr.url)).map((pr) => newer.get(pr.url) ?? pr)
      for (const pr of pullRequests) seen.add(pr.url)
      return { ...entry, pullRequests }
    })
    if (!elsewhere) return listed
    const viewers = new Set(listed.map((entry) => entry.viewer))
    const outside = [
      ...this.outsideGithub(await elsewhere.searches(viewers), seen),
      ...this.outsideOthers(await elsewhere.others, seen),
    ]
    const places = await Promise.all(repositories.map(async ({ repo }) => (await remotePlaceOf(repo.root)).key))
    return this.withOwnPlaces(listed, places, outside, titles)
  }

  /**
   * Puts what a search found in a repository some project here holds with that project: its own list can be minutes
   * older than the search. Where the project's own account cannot read the repository, the row stays with the account
   * that found it and names the project, so the page can say why no work starts from there.
   */
  private withOwnPlaces(
    listed: RepositoryPullRequests[],
    places: readonly string[],
    outside: readonly RepositoryPullRequests[],
    titles: Map<string, string>,
  ): RepositoryPullRequests[] {
    const own = [...listed]
    const rest: RepositoryPullRequests[] = []
    for (const entry of outside) {
      const key = this.placeKeyOf(entry)
      const holding = places.flatMap((place, at) => (key && place === key ? [at] : []))
      const at = holding.find((index) => own[index]!.availability === 'ready' && !own[index]!.error) ?? holding[0]
      if (at === undefined) {
        rest.push(entry)
        continue
      }
      const project = own[at]!
      const more = this.annotate(entry.pullRequests, titles)
      if (project.availability === 'ready' && !project.error)
        own[at] = {
          ...project,
          pullRequests: [...entry.pullRequests, ...project.pullRequests],
          threads: { ...project.threads, ...more.threads },
          local: { ...project.local, ...more.local },
        }
      else rest.push({ ...entry, ...more, heldBy: project.projectName })
    }
    return [...own, ...rest]
  }

  /** The server and path of a repository a search found, to compare with the checkouts here. */
  private placeKeyOf({ repoId, repoName, pullRequests }: RepositoryPullRequests): string {
    const remote = this.elsewhereRemotes.get(repoId.toLowerCase())
    // GitHub's search names no remote; its pull requests' links say which server it searched.
    return remotePlace(remote ?? `https://${new URL(pullRequests[0]!.url).host}/${repoName}`).key
  }

  /** The service each project's repository is on, by repository id, as its last look found it. */
  private readonly services = new Map<string, ForgeService>()

  /** Ramu's own state for listed pull requests: the threads working on each and replies drafted for it. */
  private annotate(pullRequests: readonly PullRequestSummary[], titles: Map<string, string>) {
    const threads: Record<string, { taskId: string; title: string }[]> = {}
    const local: RepositoryPullRequests['local'] = {}
    const batches = pullRequests.length ? this.drafts() : []
    for (const pr of pullRequests) {
      const linked = this.threadsFor(pr.url).filter((taskId) => titles.has(taskId))
      if (linked.length) threads[pr.url] = linked.map((taskId) => ({ taskId, title: titles.get(taskId)! }))
      const { draftsReady, agentWorking } = this.localState(pr.url, linked, batches)
      const handled =
        pr.state === 'open' && (pr.mergeable === 'conflicts' || pr.checks === 'failure') && this.handled(pr)
      if (draftsReady || agentWorking || handled)
        local[pr.url] = { draftsReady, agentWorking, ...(handled ? { handled } : {}) }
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
        const readAt = Date.now()
        const read = this.answeredList(await pullRequestPage(this.workspace.getRepository(repoId).root, cursor), readAt)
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
  private involved = new Map<string, { at: number; rows: InvolvedRows }>()
  /** The checkout each GitHub account was last searched through, so a refresh searches before any list answers. */
  private readonly accountRoots = new Map<string, string>()
  /** Rate-limit backoff for involved-PR searches per checkout root, so failed searches do not hammer GitHub. */
  private involvedRetryAt = new Map<string, number>()
  /** Searches running now, so the phone and the desktop asking at once share one. */
  private searching = new Map<string, Promise<{ at: number; rows: InvolvedRows }>>()

  private searchInvolved(root: string) {
    const running = this.searching.get(root)
    if (running) return running
    const at = Date.now()
    const search = listInvolvedPullRequests(root)
      .then((found) => {
        this.involvedRetryAt.delete(root)
        const entry = { at, rows: this.searched(found, at) }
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

  /** A search's rows with what later reads said, and what the search says given to the lists read before it. */
  private searched<R extends { viewer: string | null; pr: PullRequestSummary }>(rows: readonly R[], at: number): R[] {
    const byViewer = new Map<string | null, PullRequestSummary[]>()
    const now = rows.map((row) => ({ ...row, pr: this.newest(row.pr, at, row.viewer) }))
    for (const { viewer, pr } of now) byViewer.set(viewer, [...(byViewer.get(viewer) ?? []), pr])
    for (const [viewer, found] of byViewer) this.sawRows(found, at, viewer)
    return now
  }

  /**
   * Open pull requests that involve the account signed in at `root`, in any repository. A search still running
   * is shared, and a failed one answers with what the last one found.
   */
  private async involvedBy(root: string, force: boolean): Promise<InvolvedRows | null> {
    const now = Date.now()
    const cached = this.involved.get(root)
    const retryAt = this.involvedRetryAt.get(root)
    if (!force && retryAt && now < retryAt) return cached?.rows ?? null
    if (!force && cached && now - cached.at < STALE) return cached.rows
    try {
      const { rows } = await this.searchInvolved(root)
      this.elsewhereFailures.worked(root)
      return rows
    } catch (error) {
      this.elsewhereFailures.failed(root, error)
      return cached?.rows ?? null
    }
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
      // A restarted host has not searched yet; the page's list came from before. Only the search that finds this
      // repository is waited for, not the rest of the page.
      await this.startOverview({ includeClosed: false, force: false }).parts.until(known)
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
    const at = Date.now()
    this.searchingElsewhere ??= listInvolvedElsewhere(organizations, bitbucketRepositories)
      .then((rows) => (this.elsewhere = { at, rows: this.searched(rows, at) }))
      .finally(() => (this.searchingElsewhere = null))
    return this.searchingElsewhere
  }

  /**
   * What the accounts' searches found in repositories no project holds, so the page also shows the person's work and
   * the reviews asked of them elsewhere. Pull requests in `seen` are already listed; the rest are added to it.
   */
  private outsideGithub(searches: readonly AccountSearch[], seen: Set<string>): RepositoryPullRequests[] {
    const byRepository = new Map<string, RepositoryPullRequests>()
    const found = new Map<string, string>()
    for (const { root, rows } of searches)
      for (const { viewer, repository, pr: listed } of rows) {
        const pr = this.withAnswers(listed, this.involved.get(root)?.at ?? 0)
        // The first account to find a repository is the one its rows were listed as.
        if (!found.has(repository.toLowerCase())) found.set(repository.toLowerCase(), root)
        addOutside(byRepository, seen, { repoId: outsideRepoId(repository), repository, service: 'github', viewer }, pr)
      }
    if (this.outsideRoots.size > 500) this.outsideRoots.clear()
    for (const [repository, root] of found) this.outsideRoots.set(repository, root)
    return [...byRepository.values()]
  }

  /**
   * What involves the person on GitLab, Bitbucket and Azure DevOps: each account is searched as a whole, so their pull
   * requests list even when no project here is on that service. Azure DevOps searches the organizations of the projects
   * here too. A failed search answers with what the last one found.
   */
  private async otherServices(
    repositories: readonly { repo: { root: string } }[],
    force: boolean,
  ): Promise<InvolvedPullRequest[]> {
    if (!this.standIns) return []
    const last = this.elsewhere
    if (!force && last && Date.now() - last.at < STALE) return last.rows
    try {
      const organizations = await Promise.all(
        repositories.map(async ({ repo }) => (await azureRepositoryOf(repo.root))?.organization),
      )
      // Bitbucket is searched in the workspaces of the repositories Ramu knows when its token may not list them.
      const bitbucket = await Promise.all(
        repositories.map(({ repo }) => bitbucketRepositoryOf(repo.root).catch(() => null)),
      )
      const known = [...bitbucket, ...[...this.elsewhereRemotes.values()].map(parseBitbucketRemote)]
      const { rows } = await this.searchElsewhere(
        [...new Set(organizations.filter((name): name is string => !!name))],
        [...new Set(known.flatMap((repo) => (repo ? [`${repo.workspace}/${repo.slug}`] : [])))],
      )
      this.elsewhereFailures.worked('')
      return rows
    } catch (error) {
      this.elsewhereFailures.failed('', error)
      return last?.rows ?? []
    }
  }

  private outsideOthers(rows: readonly InvolvedPullRequest[], seen: Set<string>): RepositoryPullRequests[] {
    const byRepository = new Map<string, RepositoryPullRequests>()
    for (const { service, origin, repository, remote, viewer, pr: listed } of rows) {
      const pr = this.withAnswers(listed, this.elsewhere?.at ?? 0)
      const repoId = outsideRepoId(repository, { service, origin })
      // An id this host could not take back (a path a service allows but Ramu refuses) is not listed.
      if (!outsidePlace(repoId)) continue
      if (this.elsewhereRemotes.size > 500) this.elsewhereRemotes.clear()
      this.elsewhereRemotes.set(repoId.toLowerCase(), remote)
      addOutside(byRepository, seen, { repoId, repository, service, viewer }, pr)
    }
    return [...byRepository.values()]
  }

  /** The list for the Pull requests tab: the cached one when fresh, otherwise a new read. */
  async list(
    cwd: string,
    repoId: string,
    options: { includeClosed: boolean; force: boolean; maxAge?: number; onRows?: (list: PullRequestList) => void },
  ): Promise<PullRequestList> {
    const outside = outsideRepository(repoId)
    if (outside) return this.readOutside(repoId, outside, cwd, options)
    const entry = this.entries.get(repoId)
    const needsClosed = options.includeClosed && entry?.hasClosed === false
    if (!options.force && entry?.list && !needsClosed && Date.now() - entry.at < (options.maxAge ?? STALE))
      return entry.list
    // The page shows open pull requests, and reading the closed ones with them takes GitHub twice as long.
    const list = await this.read(repoId, cwd, options.includeClosed, options.onRows)
    if (!options.includeClosed && this.leftOpenList(repoId, list))
      void this.read(repoId, cwd, true).catch(() => {
        // The next look tries again; what was asked for is here.
      })
    return list
  }

  /**
   * The list of just the pull request `url` names, always read from the service: what decides about one the kept lists
   * do not have (merged since, further back than they go, or only just opened).
   */
  async one(cwd: string, url: string): Promise<PullRequestList> {
    const readAt = Date.now()
    const list = this.answeredList(await onePullRequest(cwd, url), readAt)
    this.sawRows(list.pullRequests, readAt, list.viewer)
    return list
  }

  /**
   * Reads a thread's pull requests that were open when last seen from their service again. The lists are minutes old, a
   * repository in no project has none that is read by itself, and one can land without Ramu, by a push of its commits.
   * One that cannot be read now stays as it was.
   */
  async rereadOpen(taskId: string): Promise<void> {
    const open = (this.links()[taskId] ?? []).filter((entry) => entry.snapshot.state === 'open')
    const read = await Promise.all(
      open.map(async ({ repoId, url }) => {
        try {
          const cwd = outsideRepository(repoId)
            ? ((await this.outsideRoot(repoId)) ?? this.workspace.listBindings(taskId)[0]?.cwd)
            : this.workspace.getRepository(repoId).root
          return cwd ? (await this.one(cwd, url)).pullRequests.find((pr) => pr.url === url) : undefined
        } catch {
          return undefined
        }
      }),
    )
    const now = new Map(read.flatMap((pr) => (pr ? [[pr.url, pr] as const] : [])))
    if (!now.size) return
    const next = Object.fromEntries(
      Object.entries(this.links()).map(([id, links]) => [
        id,
        links.map((entry) => {
          const pr = now.get(entry.url)
          return pr ? { ...entry, snapshot: snapshotOf(pr, entry.snapshot) } : entry
        }),
      ]),
    )
    if (!this.saveLinks(next)) return
    this.changed()
    const ended = open.filter(({ url }) => now.has(url) && now.get(url)!.state !== 'open')
    for (const repoId of new Set(ended.map((entry) => entry.repoId))) this.announce(repoId)
    for (const [id, links] of Object.entries(next)) if (links.some(({ url }) => now.has(url))) this.tell(id, links)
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
    const readAt = Date.now()
    let list: PullRequestList
    if (outsidePlace(repoId)) {
      // `cwd` is already the stand-in checkout the handler found for it.
      list = await listPullRequests(cwd, { includeClosed: true })
    } else list = await listRepositoryPullRequests(cwd, repository)
    list = this.answeredList(list, readAt)
    this.entries.set(repoId, { at: Date.now(), list, checkedOut: null })
    this.sawRows(list.pullRequests, readAt, list.viewer, repoId)
    return list
  }

  /** Whether a thread's pull request was open and is no longer listed, so only the closed ones say how it ended. */
  private leftOpenList(repoId: string, list: PullRequestList): boolean {
    if (list.availability !== 'ready' || this.entries.get(repoId)?.hasClosed || list.more?.open) return false
    const open = new Set(list.pullRequests.map((pr) => pr.url))
    return Object.values(this.links()).some((links) =>
      links.some((entry) => entry.repoId === repoId && entry.snapshot.state === 'open' && !open.has(entry.url)),
    )
  }

  /** The viewer the last list of this repository was read as; null before a read. */
  viewer(repoId: string): string | null {
    return this.entries.get(repoId)?.list?.viewer ?? null
  }

  /** After a push, a merge or any change on the service, the next look should not wait for the timer. */
  invalidate(repoId: string): void {
    // A read already under way may have looked before the change, so nobody new takes its answer.
    this.changes.set(repoId, this.changesOf(repoId) + 1)
    this.overviews.clear()
    const entry = this.entries.get(repoId)
    if (entry) {
      entry.at = 0
      delete entry.pending
    }
    if (!outsideRepository(repoId)) return
    for (const search of this.involved.values()) search.at = 0
    if (this.elsewhere) this.elsewhere.at = 0
  }
  /**
   * A pull request was opened, linked, merged, closed or reverted, or the accounts changed: the kept lists are due and
   * every app reads again. Without `repoId`, that is every repository's.
   */
  announce(repoId?: string): void {
    for (const id of repoId === undefined ? [...this.entries.keys()] : [repoId]) this.invalidate(id)
    this.onAnnounced?.()
  }
  /** Tells the apps to read pull requests again. */
  onAnnounced: (() => void) | null = null
  /** How often each repository changed through Ramu or a live update, to tell a read that began before from one after. */
  private readonly changes = new Map<string, number>()
  private changesOf = (repoId: string) => this.changes.get(repoId) ?? 0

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
   * populating the per-repository cache so `overview()` and `poll()` avoid N separate queries. It answers once the
   * batches have started, with each repository's own wait: whether its batch settled it, or it needs its own read.
   */
  private async githubBatches(
    targets: readonly { repoId: string; root: string }[],
    options: { includeClosed: boolean; force: boolean; maxAge: number },
  ): Promise<Map<string, Promise<boolean>>> {
    const waits = new Map<string, Promise<boolean>>()
    const now = Date.now()
    const due = targets.filter(({ repoId }) => {
      const entry = this.entries.get(repoId)
      if (entry?.pending) return false
      if (!options.force && entry?.retryAt && now < entry.retryAt) return false
      const needsClosed = options.includeClosed && entry?.hasClosed === false
      if (!options.force && entry?.list && !needsClosed && now - entry.at < options.maxAge) return false
      return true
    })
    if (due.length < 2) return waits
    const groups = new Map<string, { repoId: string; root: string; slug: string }[]>()
    await Promise.all(
      due.map(async (item) => {
        const remote = await forgeRemoteOf(item.root).catch(() => null)
        // GitHub answers a search for another service's repositories as if they had no pull requests.
        if (!remote || (await serviceOf(item.root).catch(() => null)) !== 'github') return
        const account = await resolvedAccountChoice(item.root).catch(() => null)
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
        const settled = this.readBatch(chunk, options.includeClosed)
        for (const { repoId } of chunk)
          waits.set(
            repoId,
            settled.then((ids) => ids.has(repoId)),
          )
      }
    }
    return waits
  }

  /** Reads one batch into the cache and answers which repositories it settled. */
  private async readBatch(
    chunk: readonly { repoId: string; root: string; slug: string }[],
    includeClosed: boolean,
  ): Promise<Set<string>> {
    const settled = new Set<string>()
    const changes = new Map(chunk.map(({ repoId }) => [repoId, this.changesOf(repoId)]))
    const askedAt = Date.now()
    try {
      const [lists, branches] = await Promise.all([
        listGithubPullRequestsAcross(chunk[0]!.root, [...new Set(chunk.map((item) => item.slug))], { includeClosed }),
        Promise.all(chunk.map((item) => currentBranch(item.root).catch(() => null))),
      ])
      const readAt = Date.now()
      for (const [position, { repoId, slug }] of chunk.entries()) {
        // Dozens of repositories are answered at once: calls are answered between them.
        if (position) await nextTurn()
        const read = lists.get(slug.toLowerCase())
        if (!read || changes.get(repoId) !== this.changesOf(repoId)) continue
        const list = this.answeredList(read, askedAt)
        const checkedOut = branches[position] ?? null
        this.entries.set(repoId, {
          at: readAt,
          list,
          hasClosed: includeClosed,
          checkedOut,
          ...(list.availability === 'ready' ? {} : { retryAt: readAt + UNAVAILABLE_PAUSE }),
        })
        this.absorb(repoId, list, checkedOut)
        this.keepListed(list.pullRequests, askedAt)
        this.sawRows(list.pullRequests, askedAt, list.viewer, repoId)
        settled.add(repoId)
      }
    } catch (error) {
      // Any other failure leaves each repository to its own read.
      if (!isRateLimitError(error)) return settled
      const retryAt = retryAtOf(error, RATE_LIMIT_PAUSE)
      for (const { repoId } of chunk) {
        const existing = this.entries.get(repoId)
        this.entries.set(repoId, {
          at: Date.now(),
          list: existing?.list ?? null,
          hasClosed: existing?.hasClosed ?? false,
          checkedOut: existing?.checkedOut ?? null,
          retryAt,
          error: error instanceof Error ? error.message : String(error),
        })
        settled.add(repoId)
      }
    }
    return settled
  }

  /**
   * Reads one repository's list into the cache. Everyone asking while it is read shares the answer, unless they need
   * the closed ones and it leaves them out. `onRows` is told the rows before the slower details each of them has.
   */
  private read(
    repoId: string,
    cwd: string,
    includeClosed: boolean,
    onRows?: (list: PullRequestList) => void,
  ): Promise<PullRequestList> {
    const existing = this.entries.get(repoId)
    if (existing?.pending && (existing.pending.includeClosed || !includeClosed)) return existing.pending.list
    const pending = {
      includeClosed,
      list: this.readList(repoId, cwd, includeClosed, (rows) => onRows?.(withKnownDetails(rows, existing?.list))),
    }
    this.entries.set(repoId, { ...(existing ?? { at: 0, list: null, checkedOut: null }), pending })
    return pending.list.finally(() => {
      const entry = this.entries.get(repoId)
      if (entry?.pending === pending) delete entry.pending
    })
  }

  private async readList(
    repoId: string,
    cwd: string,
    includeClosed: boolean,
    onRows: (list: PullRequestList) => void,
  ): Promise<PullRequestList> {
    const keep = (entry: Omit<Entry, 'pending'>) => {
      // A read that also has the closed ones may have started meanwhile; it goes on.
      const pending = this.entries.get(repoId)?.pending
      this.entries.set(repoId, { ...entry, ...(pending ? { pending } : {}) })
    }
    let change = this.changesOf(repoId)
    try {
      let readAt = 0
      const attempt = () => {
        readAt = Date.now()
        return Promise.all([
          listPullRequests(cwd, { includeClosed, onRows }).then((read) => this.answeredList(read, readAt)),
          currentBranch(cwd).catch(() => null),
        ])
      }
      let [list, checkedOut] = await attempt()
      if (change !== this.changesOf(repoId)) {
        // It may have looked before the change. One more look; if changes keep coming, the list stays due.
        change = this.changesOf(repoId)
        ;[list, checkedOut] = await attempt()
      }
      keep({
        at: change === this.changesOf(repoId) ? Date.now() : 0,
        list,
        hasClosed: includeClosed,
        checkedOut,
        ...(list.availability === 'ready' ? {} : { retryAt: Date.now() + UNAVAILABLE_PAUSE }),
      })
      this.absorb(repoId, list, checkedOut)
      this.keepListed(list.pullRequests, readAt)
      this.sawRows(list.pullRequests, readAt, list.viewer, repoId)
      return list
    } catch (error) {
      const last = this.entries.get(repoId)
      keep({
        at: Date.now(),
        list: last?.list ?? null,
        hasClosed: last?.hasClosed ?? false,
        checkedOut: last?.checkedOut ?? null,
        retryAt: retryAtOf(error, isRateLimitError(error) ? RATE_LIMIT_PAUSE : STALE),
        error: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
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
    const tasks = this.workspace.tasksOn(repoId)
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
    const batches = await this.githubBatches(
      due.map(([repoId, root]) => ({ repoId, root })),
      { includeClosed: false, force: false, maxAge: stale },
    )
    await Promise.all(batches.values())
    const remaining = due.filter(([repoId, root]) => {
      const entry = this.entries.get(repoId)
      const fresh = entry && Date.now() - entry.at < (this.liveRoot(root) ? Math.max(stale, LIVE_STALE) : stale)
      return !(entry?.pending || fresh || (entry?.retryAt && Date.now() < entry.retryAt))
    })
    await eachLimited(remaining, OVERVIEW_READS, async ([repoId, root]) => {
      if (this.stopping) return
      await this.read(repoId, root, true).then(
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
    ...(pr.updatedAt ? { updatedAt: pr.updatedAt } : {}),
    state: pr.state,
    draft: pr.draft,
    checks: pr.checks,
    ...(pr.checksCancelled ? { checksCancelled: true } : {}),
    reviewDecision: pr.reviewDecision,
    mergeable: pr.mergeable,
    ...(pr.merging ? { merging: pr.merging } : {}),
    openThreads: pr.openThreads,
    role,
    ...(headCommit ? { headCommit } : {}),
    ...(viewerReview ? { viewerReview } : {}),
    ...(!forgeNewer && previous?.reviewedCommit ? { reviewedCommit: previous.reviewedCommit } : {}),
    ...(!forgeNewer && previous?.reviewedVerdict ? { reviewedVerdict: previous.reviewedVerdict } : {}),
    ...(!forgeNewer && previous?.reviewedAt !== undefined ? { reviewedAt: previous.reviewedAt } : {}),
    ...(waiting ? { waiting } : {}),
    ...(pr.approvedBy ? { approvedBy: pr.approvedBy } : {}),
    ...reviewSnapshot(pr),
  }
}

/** The parts of a review `reviewTurn` reads, kept with a link. */
const reviewSnapshot = (
  pr: Partial<Pick<PullRequestSummary, 'changesRequestedBy' | 'changesRequestedAt' | 'answers'>>,
): Partial<Link['snapshot']> => ({
  ...(pr.changesRequestedBy?.length ? { changesRequestedBy: pr.changesRequestedBy } : {}),
  ...(pr.changesRequestedAt ? { changesRequestedAt: pr.changesRequestedAt } : {}),
  ...(pr.answers ? { answers: pr.answers } : {}),
})

function withLink(links: Link[] | undefined, repoId: string, pr: PullRequestSummary): Link[] {
  const rest = (links ?? []).filter((entry) => entry.url !== pr.url)
  const previous = (links ?? []).find((entry) => entry.url === pr.url)?.snapshot
  return [...rest, { repoId, url: pr.url, number: pr.number, snapshot: snapshotOf(pr, previous) }]
}

/** Adds a pull request to the entry of its repository, which no project holds, unless it is listed already. */
function addOutside(
  byRepository: Map<string, RepositoryPullRequests>,
  seen: Set<string>,
  place: Pick<RepositoryPullRequests, 'repoId' | 'service' | 'viewer'> & { repository: string },
  pr: PullRequestSummary,
): void {
  if (seen.has(pr.url)) return
  seen.add(pr.url)
  const entry = byRepository.get(place.repoId)
  if (entry) {
    entry.pullRequests.push(pr)
    return
  }
  byRepository.set(place.repoId, {
    projectId: '',
    projectName: place.repository,
    repoId: place.repoId,
    repoName: place.repository,
    availability: 'ready',
    service: place.service,
    viewer: place.viewer,
    pullRequests: [pr],
    threads: {},
    local: {},
    outside: true,
  })
}

/** Rows whose details are still being read, with those the last list had for the same commit. */
function withKnownDetails(list: PullRequestList, last: PullRequestList | null | undefined): PullRequestList {
  if (!last) return list
  const known = new Map(last.pullRequests.map((pr) => [pr.url, pr]))
  return {
    ...list,
    pullRequests: list.pullRequests.map((pr) => {
      const before = known.get(pr.url)
      if (!before || before.headCommit !== pr.headCommit) return pr
      const waiting = pr.waiting ?? before.waiting
      return {
        ...pr,
        checks: pr.checks ?? before.checks,
        openThreads: pr.openThreads ?? before.openThreads,
        ...(!pr.answers && before.answers && pr.lastReviewAt === undefined ? { answers: before.answers } : {}),
        ...(waiting ? { waiting } : {}),
      }
    }),
  }
}

/**
 * The server of a remote's address, and the repository on it as one comparable key, in lower case. The server is part
 * of the key: a mirror often has the same owner and name on another one.
 */
function remotePlace(url: string): { host: string; key: string } {
  const found = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+(?=\/))?[/:](.+?)(?:\.git)?\/?$/i.exec(url)
  const host = found?.[1]?.toLowerCase() ?? ''
  // Azure DevOps writes one repository's address in several ways, on several servers.
  const azure = parseAzureRemote(url)
  const path = azure ? `${azure.organization}/${azure.project}/${azure.repo}` : found?.[2]
  return { host, key: path ? `${azure ? 'azure' : host}/${path}`.toLowerCase() : '' }
}

const remotePlaceOf = async (root: string) => remotePlace((await publishRemoteUrl(root)) ?? '')
