// Issues for Work → Issues from the forges a project's repositories are on, read through the same sign-in as their
// pull requests: GitHub's GraphQL API (through `gh` or a saved token) and GitLab's REST API.
import { forgeRemoteOf, githubAvailability, githubGraphql } from './github'
import { LIST_PAGE, advanceCursor, startCursor, type ListCursor } from '@ramu/shared/listPages'
import { ISSUE_COMMENTS, type IssueDetail, type IssuePerson, type IssueState } from '@ramu/shared/issues'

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
  /** The read holds only the first issues of a list that cannot be read further. */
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
    Infinity,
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

/**
 * The words of a search as GitHub terms: each quoted, so what is typed cannot add a qualifier such as `repo:` and
 * widen the search. GitHub refuses long queries, so only the first words go.
 */
export const githubSearchWords = (query: string) =>
  query
    .replace(/["\\]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((word) => `"${word}"`)
    .join(' ')

/**
 * GitHub's own search for issues matching `query`, newest change first, in the `owner/repo` repositories given or,
 * without any, anywhere the account is involved. One request; `capped` says there are more matches than it returned.
 */
export async function githubSearchIssues(
  cwd: string,
  repositories: readonly string[] | null,
  query: string,
  state: IssueState | 'all',
): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const scope = repositories ? repositories.map((name) => `repo:${name}`).join(' ') : 'involves:@me archived:false'
  const only = state === 'all' ? '' : ` is:${state}`
  const read = await searchIssues(cwd, `${scope} is:issue${only} ${githubSearchWords(query)}`, undefined)
  return { viewer: read.viewer, issues: read.issues, capped: !!read.cursor }
}

/** The repository's issue with that number, which GitHub's text search does not find; null when it has none. */
export async function githubIssueByNumber(cwd: string, number: number): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  try {
    const raw = await githubGraphql<{ viewer: { login: string }; repository: { issue: unknown } | null }>(
      cwd,
      `query($owner: String!, $repo: String!, $number: Int!) {
        viewer { login }
        repository(owner: $owner, name: $repo) { issue(number: $number) { ${ISSUE_FIELDS} } }
      }`,
      { owner: remote.owner, repo: remote.repo, number },
    )
    return { viewer: raw.viewer.login, issues: parseGithubIssues([raw.repository?.issue]) }
  } catch (error) {
    // A repository without that number answers with an error rather than an empty issue.
    if (error instanceof Error && /Could not resolve to an? (Issue|issue)/.test(error.message)) return null
    throw error
  }
}

interface RawGithubPerson {
  login: string
  avatarUrl?: string
}
interface RawGithubDetail {
  body?: string
  createdAt?: string
  author: RawGithubPerson | null
  assignees?: { nodes: RawGithubPerson[] }
  labels?: { nodes: { name: string; color?: string }[] } | null
  milestone?: { title: string } | null
  comments?: {
    totalCount: number
    nodes: {
      id: string
      body: string
      createdAt: string
      url: string
      isMinimized?: boolean
      author: RawGithubPerson | null
    }[]
  }
}

const githubPerson = (person: RawGithubPerson | null): IssuePerson | null =>
  person ? { name: person.login, ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}) } : null

/** GitHub's answer for one issue. A comment its repository hid (as spam or outdated) stays hidden. */
export function parseGithubDetail(raw: RawGithubDetail): IssueDetail {
  const comments = raw.comments?.nodes ?? []
  return {
    body: raw.body ?? '',
    author: githubPerson(raw.author),
    createdAt: Date.parse(raw.createdAt ?? '') || 0,
    assignees: (raw.assignees?.nodes ?? []).flatMap((person) => githubPerson(person) ?? []),
    labels: (raw.labels?.nodes ?? []).map(({ name, color }) => ({ name, ...(color ? { color } : {}) })),
    milestone: raw.milestone?.title ?? null,
    priority: null,
    comments: comments
      .filter((comment) => !comment.isMinimized)
      .map((comment) => ({
        id: comment.id,
        author: githubPerson(comment.author),
        body: comment.body,
        at: Date.parse(comment.createdAt) || 0,
        url: comment.url,
      })),
    more: (raw.comments?.totalCount ?? 0) > comments.length,
  }
}

/** One issue of any GitHub repository in full, read with the account this checkout signs in with; null without one. */
export async function githubIssueDetail(cwd: string, repository: string, number: number): Promise<IssueDetail | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const [owner, repo] = repository.split('/')
  const raw = await githubGraphql<{ repository: { issue: RawGithubDetail | null } | null }>(
    cwd,
    `query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        issue(number: $number) {
          body createdAt
          author { login avatarUrl(size: 48) }
          assignees(first: 10) { nodes { login avatarUrl(size: 48) } }
          labels(first: 20) { nodes { name color } }
          milestone { title }
          comments(last: ${ISSUE_COMMENTS}) {
            totalCount
            nodes { id body createdAt url isMinimized author { login avatarUrl(size: 48) } }
          }
        }
      }
    }`,
    { owner, repo, number },
  )
  return raw.repository?.issue ? parseGithubDetail(raw.repository.issue) : null
}
