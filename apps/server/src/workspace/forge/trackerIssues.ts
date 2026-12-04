// Issues for Work → Issues from the forges a project's repositories are on, read through the same sign-in as their
// pull requests: GitHub's GraphQL API (through `gh` or a saved token) and GitLab's REST API.
import { forgeRemoteOf, githubAvailability, githubGraphql } from './github'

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

const REPOSITORY_QUERY = `query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${ISSUE_FIELDS} } }
  }
}`

const INVOLVED_QUERY = `query {
  viewer { login }
  search(query: "is:issue is:open involves:@me archived:false sort:updated-desc", type: ISSUE, first: 50) {
    nodes { ... on Issue { ${ISSUE_FIELDS} } }
  }
}`

/** Open issues of the checkout's GitHub repository; null when GitHub is not available there. */
export async function githubRepositoryIssues(cwd: string): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  const raw = await githubGraphql<{
    viewer: { login: string }
    repository: { issues: { nodes: unknown[] } } | null
  }>(cwd, REPOSITORY_QUERY, { owner: remote.owner, name: remote.repo })
  return { viewer: raw.viewer.login, issues: parseGithubIssues(raw.repository?.issues.nodes ?? []) }
}

/**
 * Open issues anywhere on GitHub that involve the account this checkout signs in with: assigned to it, mentioning it,
 * opened or commented on by it.
 */
export async function githubInvolvedIssues(cwd: string): Promise<ForgeTrackerRead | null> {
  if ((await githubAvailability(cwd)) !== 'ready') return null
  const raw = await githubGraphql<{ viewer: { login: string }; search: { nodes: unknown[] } }>(cwd, INVOLVED_QUERY, {})
  return { viewer: raw.viewer.login, issues: parseGithubIssues(raw.search.nodes) }
}
