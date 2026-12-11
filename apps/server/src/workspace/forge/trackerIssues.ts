// Issues for Work → Issues from the forges a project's repositories are on, read through the same sign-in as their
// pull requests: GitHub's GraphQL API (through `gh` or a saved token) and GitLab's REST API.
import { forgeRemoteOf, githubAvailability, githubGraphql } from './github'
import { LIST_PAGE, advanceCursor, startCursor, type ListCursor } from '@ramu/shared/listPages'

/** An issue as a forge gives it, before the host links it to projects, threads and pull requests. */
export interface ForgeTrackerIssue {
  number: number
  /** `owner/repo` on GitHub, the project path on GitLab. */
  repository: string
  title: string
  url: string
  state: 'open' | 'closed'
  status: string
  assignees: string[]
  updatedAt: number
  body: string
}

export interface ForgeTrackerRead {
  /** The account the issues were read as, so "assigned to me" can be told. */
  viewer: string | null
  issues: ForgeTrackerIssue[]
  /** Where the list continues after these issues; null or absent when they are all of it. */
  cursor?: ListCursor | null
  /** The read holds only the first issues of a list the service cannot page. */
  capped?: boolean
}

const ISSUE_FIELDS = `number title url state updatedAt bodyText repository { nameWithOwner } assignees(first: 10) { nodes { login } }`

interface RawGithubIssue {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED'
  updatedAt: string
  bodyText?: string
  repository: { nameWithOwner: string }
  assignees: { nodes: { login: string }[] }
}

const isIssue = (node: unknown): node is RawGithubIssue =>
  !!node &&
  typeof (node as RawGithubIssue).number === 'number' &&
  typeof (node as RawGithubIssue).url === 'string' &&
  typeof (node as RawGithubIssue).repository?.nameWithOwner === 'string'

/** GitHub's answer as tracker issues; a node that is not an issue (search can return others) is dropped. */
export function parseGithubIssues(nodes: readonly unknown[]): ForgeTrackerIssue[] {
  return nodes.filter(isIssue).map((node) => ({
    number: node.number,
    repository: node.repository.nameWithOwner,
    title: node.title,
    url: node.url,
    state: node.state === 'CLOSED' ? 'closed' : 'open',
    status: node.state === 'CLOSED' ? 'Closed' : 'Open',
    assignees: (node.assignees?.nodes ?? []).map((entry) => entry.login),
    updatedAt: Date.parse(node.updatedAt) || 0,
    body: node.bodyText ?? '',
  }))
}

const SEARCH_QUERY = `query($query: String!, $after: String) {
  viewer { login }
  search(query: $query, type: ISSUE, first: ${LIST_PAGE}, after: $after) {
    nodes { ... on Issue { ${ISSUE_FIELDS} } }
    pageInfo { hasNextPage endCursor }
  }
}`

/** GitHub's search takes times to the second, which is also how precisely it reports them. */
const searchTime = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, '+00:00')

/**
 * One page of a GitHub issue search, newest change first, after `cursor` (from the start without one). Issues are
 * told apart by address, since a search across repositories repeats numbers.
 */
async function searchIssues(cwd: string, scope: string, cursor: ListCursor | undefined): Promise<ForgeTrackerRead> {
  const from = cursor ?? startCursor('open')
  const bound = from.before < Number.MAX_SAFE_INTEGER ? ` updated:<=${searchTime(from.before)}` : ''
  const raw = await githubGraphql<{
    viewer: { login: string }
    search: { nodes: unknown[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null } }
  }>(cwd, SEARCH_QUERY, { query: `${scope}${bound} sort:updated-desc`, after: from.token || null })
  const issues = parseGithubIssues(raw.search.nodes)
  const next = advanceCursor(
    from,
    {
      rows: issues.map((issue) => ({ ...issue, key: issue.url })),
      next: raw.search.pageInfo?.hasNextPage ? (raw.search.pageInfo.endCursor ?? '') : null,
    },
    'updated',
  )
  const kept = new Set(next.rows.map((row) => row.url))
  return { viewer: raw.viewer.login, issues: issues.filter((issue) => kept.has(issue.url)), cursor: next.cursor }
}

/** Open issues of the checkout's GitHub repository, from `cursor` when given; null when GitHub is not available there. */
export async function githubRepositoryIssues(cwd: string, cursor?: ListCursor): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  return searchIssues(cwd, `repo:${remote.owner}/${remote.repo} is:issue is:open`, cursor)
}

/**
 * Open issues anywhere on GitHub that involve the account this checkout signs in with: assigned to it, mentioning it,
 * opened or commented on by it.
 */
export async function githubInvolvedIssues(cwd: string, cursor?: ListCursor): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  return searchIssues(cwd, 'is:issue is:open involves:@me archived:false', cursor)
}
