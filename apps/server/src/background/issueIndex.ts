import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CLOSED_ISSUE_WORDS,
  ISSUE_EXCERPT_CHARS,
  ISSUES_PER_TRACKER,
  filterIssues,
  issueBrief,
  issueStateOf,
  issueSubject,
  mentionsIssue,
  type IssueFilter,
  type IssueList,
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
import type { ForgeTrackerRead } from '../workspace/forge/trackerIssues'
import { ForgeError, forgeRemoteOf, issueDetails, serviceOf } from '../workspace/forge'
import { githubInvolvedIssues, githubRepositoryIssues } from '../workspace/forge/trackerIssues'
import { gitlabProjectOf, listTrackerIssues } from '../workspace/forge/gitlab'
import { subjectKey } from './threads'

/** How long a read of every tracker answers the list before the trackers are asked again. */
const FRESH = 60_000
/** Repositories read at once; each read is a CLI or API call. */
const READS = 4
/** Issues kept from one read of every tracker, so the answer stays bounded however many trackers there are. */
const MAX_ISSUES = 1_000

type ForgeTracker = 'github' | 'gitlab'
const FORGE_NAMES: Record<ForgeTracker, string> = { github: 'GitHub', gitlab: 'GitLab' }

/** Where issues come from. Tests give fakes; the host reads its forges and connectors. */
export interface IssueSources {
  /** The tracker a project repository's issues are read from, or null when it is not on one Ramu reads issues from. */
  service(root: string): Promise<ForgeTracker | null>
  /** The repository's open issues and the account they were read as; null when the service is not signed in here. */
  repository(root: string, service: ForgeTracker): Promise<(ForgeTrackerRead & { name: string | null }) | null>
  /** Open GitHub issues anywhere that involve the account a checkout signs in with. */
  involved(root: string): Promise<ForgeTrackerRead | null>
  /** Ramu's built-in Jira and Linear connectors that are signed in. */
  connectors(): { id: string; label: string; tracker: BuiltInTracker }[]
  /** A connector's issues; `closed` adds its recently finished ones. */
  connectorIssues(id: string, limit: number, closed: boolean): Promise<ConnectorIssueRow[]>
}

/** What the index needs of the pull request index: the pull requests it already knows and each thread's own. */
export interface IssuePullRequests {
  known(): { repoId: string; pr: PullRequestSummary }[]
  linksOf(task: Task): TaskPullRequest[]
}

/** An issue as read, before threads and pull requests are linked to it. */
type ReadIssue = Omit<TrackedIssue, 'threads' | 'pullRequests'>

interface Snapshot {
  at: number
  /** Whether finished issues were asked for, which built-in trackers read only then. */
  closed: boolean
  trackers: IssueTracker[]
  issues: ReadIssue[]
  errors: IssueList['errors']
}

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
    trackerIssues(name: BuiltInTracker, limit: number, closed: boolean): Promise<ConnectorIssueRow[]>
  } | null,
): IssueSources {
  return {
    service: async (root) => {
      const service = await serviceOf(root)
      return service === 'github' || service === 'gitlab' ? service : null
    },
    repository: async (root, service) => {
      try {
        if (service === 'gitlab') {
          const project = await gitlabProjectOf(root)
          return { ...(await listTrackerIssues(root)), name: project?.path ?? null }
        }
        const remote = await forgeRemoteOf(root)
        const read = await githubRepositoryIssues(root)
        return read && { ...read, name: remote ? `${remote.owner}/${remote.repo}` : null }
      } catch (error) {
        // No remote or no sign-in means this repository has no tracker here, not that reading failed.
        if (error instanceof ForgeError && error.availability) return null
        throw error
      }
    },
    involved: githubInvolvedIssues,
    connectors: () => connectors?.issueSources() ?? [],
    connectorIssues: (id, limit, closed) => {
      if (!connectors) return Promise.reject(new Error('Connectors are unavailable.'))
      const tracker = connectors.issueSources().find((source) => source.id === id)?.tracker
      return tracker
        ? connectors.trackerIssues(tracker, limit, closed)
        : Promise.reject(new Error(`${id} is not signed in on this host.`))
    },
  }
}

async function eachLimited<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await work(items[next++]!)
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

const excerpt = (text: string) =>
  text.length > ISSUE_EXCERPT_CHARS ? `${text.slice(0, ISSUE_EXCERPT_CHARS).trimEnd()}…` : text.trim()

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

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
    const snapshot = await this.current(force, filter.state === 'closed' || filter.state === 'all')
    const projects = new Map(this.workspace.listProjects().map((project) => [project.id, project.name]))
    const { issues, total } = filterIssues(
      snapshot.issues.map((issue) => ({ ...issue, threads: [], pullRequests: [] })),
      filter,
    )
    const linked = this.linker()
    return {
      available: snapshot.trackers.length > 0,
      trackers: snapshot.trackers,
      projects: [...new Set(snapshot.issues.flatMap((issue) => (issue.projectId ? [issue.projectId] : [])))]
        .filter((id) => projects.has(id))
        .map((id) => ({ id, name: projects.get(id)! }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      issues: issues.map(linked),
      total,
      errors: snapshot.errors,
    }
  }

  /** One issue by its address, read again when the last read does not have it. */
  async find(id: string): Promise<ReadIssue> {
    const found =
      (await this.current(false, this.snapshot?.closed ?? false)).issues.find((issue) => issue.id === id) ??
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
    const issue = this.snapshot?.issues.find((entry) => entry.url === subject)
    return issue ? { key: issue.key, url: issue.url } : null
  }

  private current(force: boolean, closed: boolean): Promise<Snapshot> {
    const snapshot = this.snapshot
    if (!force && snapshot && Date.now() - snapshot.at < FRESH && (snapshot.closed || !closed))
      return Promise.resolve(snapshot)
    const reading = this.reading
    // A read already under way answers too, unless it leaves out the finished issues this one asks for.
    if (reading && (!closed || this.readingClosed)) return reading
    this.readingClosed = closed
    const next = this.read(closed)
      .then((read) => (this.snapshot = read))
      .finally(() => {
        if (this.reading === next) this.reading = null
      })
    this.reading = next
    return next
  }

  private readingClosed = false

  private async read(closed: boolean): Promise<Snapshot> {
    const trackers = new Map<string, IssueTracker>()
    const errors: IssueList['errors'] = []
    const issues = new Map<string, ReadIssue>()
    const projects = this.workspace.listProjects().filter((project) => project.id !== NO_PROJECT)
    const add = (issue: ReadIssue) => {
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
    // Each repository's own issues map to its project; issues read elsewhere find their project by repository name.
    const byRepository = new Map<string, { projectId: string; repoId: string }>()
    const accounts = new Map<string, string>()
    const reads: { service: ForgeTracker; read: ForgeTrackerRead; projectId: string | null; repoId: string | null }[] =
      []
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
        if (read.name) byRepository.set(read.name.toLowerCase(), { projectId: project.id, repoId: repo.id })
        if (service === 'github' && read.viewer && !accounts.has(read.viewer)) accounts.set(read.viewer, repo.root)
        reads.push({ service, read, projectId: project.id, repoId: repo.id })
      } catch (error) {
        trackers.set(service, { id: service, kind: service, name: FORGE_NAMES[service] })
        errors.push({ tracker: service, message: `${repo.name}: ${message(error)}` })
      }
    })
    // Each GitHub account's own search is independent of the others.
    const involved = await Promise.allSettled([...accounts.values()].map((root) => this.sources.involved(root)))
    for (const result of involved)
      if (result.status === 'rejected') errors.push({ tracker: 'github', message: message(result.reason) })
      else if (result.value) reads.push({ service: 'github', read: result.value, projectId: null, repoId: null })
    for (const { service, read, projectId, repoId } of reads) {
      const me = read.viewer?.toLowerCase()
      for (const issue of read.issues.slice(0, ISSUES_PER_TRACKER)) {
        const home = byRepository.get(issue.repository.toLowerCase())
        const own = projectId !== null && home?.repoId === repoId
        add({
          id: issue.url,
          tracker: service,
          key: `${issue.repository}#${issue.number}`,
          title: issue.title,
          url: issue.url,
          state: issue.state,
          status: issue.status,
          assignedToMe: !!me && issue.assignees.some((name) => name.toLowerCase() === me),
          projectId: own ? projectId : (home?.projectId ?? null),
          repoId: own ? repoId : (home?.repoId ?? null),
          number: issue.number,
          updatedAt: issue.updatedAt,
          excerpt: excerpt(issue.body),
        })
      }
    }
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
    for (const { source, rows } of connectorReads) {
      const tracker = source.tracker
      trackers.set(tracker, { id: tracker, kind: tracker, name: source.label })
      try {
        for (const row of await rows)
          add({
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
          })
      } catch (error) {
        errors.push({ tracker, message: message(error) })
      }
    }
    return { at: Date.now(), closed, trackers: [...trackers.values()], issues: [...issues.values()], errors }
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
