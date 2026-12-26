// Starting work from an issue, the same on the desktop, in the browser and on the phone: where its repository is, what
// goes into the message box, and which project or thread already works on it.
import { splitHiddenContext, withHiddenContext } from './chat/visibleMessage'
import type { ChatContextItem } from './chat/chatContext'
import type { IssueRow, IssueThreadLink, TrackedIssue } from './issues'
import type { Project } from './types/workspace'

/** Asked of the agent when a thread starts with a plan first: the brief stays the person's, the line only adds order. */
export const PLAN_FIRST_LINE = 'Plan first: write the plan and wait for my go-ahead before changing anything.'

/** The brief with the plan-first line after what the person would type, ahead of the hidden context. */
export function planFirstPrompt(prompt: string): string {
  const { typed, hidden } = splitHiddenContext(prompt)
  return withHiddenContext(`${typed}\n\n${PLAN_FIRST_LINE}`, hidden)
}

/** The brief as one readable text: the line that is typed, then the issue's text the agent also reads. */
export function briefText(prompt: string): string {
  const { typed, hidden } = splitHiddenContext(prompt)
  return hidden ? `${typed}\n\n${hidden}` : typed
}

/** The repository an issue is in, on its own Git server. */
export interface IssueRepository {
  /** `owner/repo`, or a GitLab project's whole path. */
  name: string
  /** The server it is on, such as `github.com`. */
  origin: string
  /** Where a clone comes from when a search on the host does not find it; github.com needs none. */
  cloneUrl?: string
}

/** The repository a GitHub or GitLab issue is in; null for a tracker with no repository (Jira, Linear). */
export function issueRepository(issue: Pick<TrackedIssue, 'tracker' | 'key' | 'url'>): IssueRepository | null {
  if (issue.tracker !== 'github' && issue.tracker !== 'gitlab') return null
  const at = issue.key.lastIndexOf('#')
  if (at <= 0) return null
  const name = issue.key.slice(0, at)
  const origin = /^https?:\/\/([^/]+)/i.exec(issue.url)?.[1]?.toLowerCase()
  if (!origin) return null
  return { name, origin, ...(origin === 'github.com' ? {} : { cloneUrl: `https://${origin}/${name}.git` }) }
}

type Placed = Pick<Project, 'id' | 'name' | 'repository'>

/** What a host has in Ramu; `projects` are its repositories. */
export interface IssueHost<P extends Placed = Placed> {
  host: string
  online: boolean
  projects: readonly P[]
}

/** Where an issue's repository is, seen from the host the work would start on. */
export type IssueHome<P extends Placed = Placed> =
  | { kind: 'here'; project: P }
  /** Another linked host in reach has it. */
  | { kind: 'elsewhere'; host: string; project: P; repository: IssueRepository }
  /** No linked host in reach has it. */
  | { kind: 'missing'; repository: IssueRepository }
  /** The issue names no repository. */
  | { kind: 'unknown' }

/** The checkout of `repository` among one host's, by its remote and never by its name. */
function checkoutOf<P extends Placed>(repository: IssueRepository, projects: readonly P[]): P | undefined {
  const wanted = `${repository.origin.replace(/:\d+$/, '')}/${repository.name}`.toLowerCase()
  return (
    projects.find((project) => project.repository === wanted) ??
    projects.find((project) => project.repository?.split('+').includes(wanted))
  )
}

/**
 * Where the repository of an issue is for work started on `host`. Only its remote decides: a repository of the same
 * name, or the only one a host has, is never taken for it.
 */
export function issueHome<P extends Placed>(
  row: Pick<IssueRow, 'host' | 'projectId'> & { issue: Pick<TrackedIssue, 'tracker' | 'key' | 'url'> },
  host: string,
  hosts: readonly IssueHost<P>[],
): IssueHome<P> {
  const repository = issueRepository(row.issue)
  if (!repository) return { kind: 'unknown' }
  const on = (entry: IssueHost<P>) =>
    // The host that listed the issue matched it by the remote it reads issues through, which a fork's own may not be.
    (entry.host === row.host ? entry.projects.find((project) => project.id === row.projectId) : undefined) ??
    checkoutOf(repository, entry.projects)
  const here = hosts.find((entry) => entry.host === host)
  const project = here && on(here)
  if (project) return { kind: 'here', project }
  for (const entry of hosts) {
    if (entry.host === host || !entry.online) continue
    const other = on(entry)
    if (other) return { kind: 'elsewhere', host: entry.host, project: other, repository }
  }
  return { kind: 'missing', repository }
}

/**
 * What the issue's button opens instead of starting again: work still going on before finished work, and a project
 * before a thread.
 */
export function startedWork(
  threads: readonly IssueThreadLink[],
  done: (thread: IssueThreadLink) => boolean,
): IssueThreadLink | undefined {
  const rank = (thread: IssueThreadLink) => (done(thread) ? 2 : 0) + (thread.project ? 0 : 1)
  return [...threads].sort((a, b) => rank(a) - rank(b))[0]
}

/** An issue a new project starts from, waiting on the New project page until its first message is sent. */
export interface ProjectIssue {
  row: { host: string; projectId: string | null; issue: Pick<TrackedIssue, 'id' | 'tracker' | 'key' | 'url' | 'title'> }
  /** What the message box shows, and the issue's text the agent reads with it. */
  typed: string
  hidden: string
  /** Its line is in the message box already. */
  filled: boolean
  /** The repository added to the project's context for it, by id, so one the person takes out stays out. */
  placed: string | null
  /** What the issue it replaces left on the page: its line and the repository added for it. */
  replaces: { typed: string; placed: string | null } | null
}

export function projectIssue(row: IssueRow, brief: string, before: ProjectIssue | null): ProjectIssue {
  const { id, tracker, key, url, title } = row.issue
  return {
    row: { host: row.host, projectId: row.projectId, issue: { id, tracker, key, url, title } },
    ...splitHiddenContext(brief),
    filled: false,
    placed: null,
    replaces: before && { typed: before.typed, placed: before.placed },
  }
}

/** The message box once the issue's line is in it: words the person wrote there themselves stay, under it. */
export function withIssueLine(current: string, issue: Pick<ProjectIssue, 'typed' | 'replaces'>): string {
  if (!current.trim() || current === issue.replaces?.typed) return issue.typed
  if (current.includes(issue.typed)) return current
  return `${issue.typed}\n\n${current}`
}

/** The project's context with the issue's repository in it, and without the one added for the issue it replaces. */
export function withIssueRepository(
  items: readonly ChatContextItem[],
  issue: Pick<ProjectIssue, 'replaces'>,
  repositoryId: string | null,
): ChatContextItem[] {
  const isRepository = (item: ChatContextItem, id: string | null | undefined) =>
    !!id && item.kind === 'repository' && item.id === id
  const kept = items.filter((item) => !isRepository(item, issue.replaces?.placed))
  return !repositoryId || kept.some((item) => isRepository(item, repositoryId))
    ? kept
    : [...kept, { kind: 'repository', id: repositoryId }]
}

/** The issue as another host's page takes it: its repository is looked for again there. */
export const issueForHost = (issue: ProjectIssue, filled: boolean): ProjectIssue => ({
  ...issue,
  filled,
  placed: null,
  replaces: null,
})

/** What names a project made from an issue, within what a title holds. */
export const issueProjectTitle = (issue: Pick<TrackedIssue, 'title' | 'key'>): string =>
  (issue.title.trim() || issue.key).slice(0, 200)

/** One value per host that lasts while the app is open, for a page that comes back to it. */
export function perHost<T>() {
  const values = new Map<string, T>()
  const listeners = new Set<() => void>()
  return {
    get: (host: string): T | null => values.get(host) ?? null,
    set(host: string, value: T | null) {
      if (value === null) values.delete(host)
      else values.set(host, value)
      listeners.forEach((listener) => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
