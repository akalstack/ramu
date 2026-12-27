// Ramu's built-in Jira and Linear connectors: their key and MCP server, checking the key, reading the person's issues
// for Work → Issues and linking a pull request on an issue, through the service's own API with the saved key and no
// model.
import { createHash } from 'node:crypto'
import type { BuiltInTracker } from '@ramu/shared/builtInConnectors'
import { advanceCursor, boundaryIso, type ListCursor } from '@ramu/shared/listPages'
import { ISSUE_COMMENTS, type IssueDetail, type IssuePerson, type IssueState } from '@ramu/shared/issues'
import { adfMarkdown } from './adfMarkdown'
import { readBounded } from './bounded'
import type { ConnectorDefinition } from './definition'

/** A built-in connector's saved key with its fields, as its credential slot keeps them. */
/** The service turned the key down: later reads say to sign in again, and a key being saved says to check it. */
export class KeyRefused extends Error {
  constructor(readonly service: string) {
    super(`${service} refused the saved key. Sign in again in Customize → Connectors.`)
  }
}

export interface TrackerKey {
  token: string
  fields: Record<string, string>
}

/** One issue as a built-in tracker reads it, before the host links it to projects, threads and pull requests. */
export interface TrackerIssue {
  key: string
  title: string
  url: string
  status: string
  state: IssueState
  updatedAt: number
  /** The tracker's project the issue is in, matched to a Ramu project by name or alias. */
  project: string
  /** Other names the same place goes by, such as a Linear team's key beside its name. */
  projectAliases: string[]
  body: string
  assignedToMe: boolean
}

/** One page of a tracker's issues, and where its list continues; null when they are the last. */
export interface TrackerPage {
  issues: TrackerIssue[]
  cursor: ListCursor | null
}

export interface TrackerSearch {
  query: string
  state: IssueState | 'all'
}

interface Tracker extends ConnectorDefinition {
  /** Who the key belongs to; a key the service refuses throws a sentence the person can act on. */
  check(key: TrackerKey, fetcher: typeof fetch): Promise<string>
  /** The page of the person's issues at `cursor`, whose state it lists, newest change first. */
  issues(key: TrackerKey, fetcher: typeof fetch, cursor: ListCursor): Promise<TrackerPage>
  /** The service's own search: every matching issue in that state, however old. */
  search(key: TrackerKey, fetcher: typeof fetch, search: TrackerSearch, limit: number): Promise<TrackerIssue[]>
  /** One issue in full, by its key. */
  issue(key: TrackerKey, fetcher: typeof fetch, issueKey: string): Promise<IssueDetail>
  /** Puts a pull request's link on an issue, once: linking the same address again changes nothing. */
  linkPullRequest(
    key: TrackerKey,
    fetcher: typeof fetch,
    issueKey: string,
    pr: { url: string; title: string },
  ): Promise<void>
}

/** Issues a page reads, the most Jira gives at once. */
const TRACKER_PAGE = 100
const MAX_ANSWER = 8 * 1024 * 1024

async function call(
  fetcher: typeof fetch,
  service: string,
  url: URL,
  init: { method?: 'GET' | 'POST'; headers: Record<string, string>; body?: unknown },
  secret: string,
): Promise<unknown> {
  if (url.protocol !== 'https:') throw new Error(`${service} is reached over https only.`)
  const scrub = (text: string) => (secret ? text.split(secret).join('[token]') : text)
  let response: Response
  try {
    response = await fetcher(url, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
  } catch (error) {
    // The cause can carry the request, key included, so only the scrubbed message travels.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Could not reach ${url.host}: ${scrub((error as Error).message).slice(0, 200)}`)
  }
  const text = await readBounded(response, MAX_ANSWER)
  if (response.status === 401) throw new KeyRefused(service)
  if (response.status === 403) throw new Error(`${service} did not allow this for your account (403).`)
  if (response.status === 400) {
    // GraphQL says what went wrong (a refused key included) in its own errors list, which the caller reads.
    const graphql = (() => {
      try {
        return record(JSON.parse(text))
      } catch {
        return {}
      }
    })()
    if (Array.isArray(graphql.errors)) return graphql
  }
  if (!response.ok) throw new Error(`${url.host} answered ${response.status}: ${scrub(text).slice(0, 200)}`)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(`${url.host} did not answer with JSON.`)
  }
}

/** The issues of a page not listed before `cursor`, and the cursor after them. */
function trackerPage(cursor: ListCursor, issues: readonly TrackerIssue[], next: string | null): TrackerPage {
  // Keys tell them apart; a tracker's issues have no number of their own.
  const page = advanceCursor(
    cursor,
    { rows: issues.map((issue) => ({ ...issue, number: 0 })), next },
    'updated',
    Infinity,
  )
  return { issues: page.rows.map(({ number: _number, ...issue }) => issue), cursor: page.cursor }
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const time = (value: unknown) => Date.parse(string(value)) || 0

// ---- Linear ----

const LINEAR_API = 'https://api.linear.app/graphql'

const LINEAR_ISSUES = `query RamuIssues($first: Int!, $filter: IssueFilter, $after: String) {
  viewer { id }
  issues(first: $first, filter: $filter, orderBy: updatedAt, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      identifier title url description updatedAt
      state { name type }
      assignee { id }
      team { key name }
      project { name }
    }
  }
}`

const LINEAR_ISSUE = `query RamuIssue($id: String!, $comments: Int!) {
  issue(id: $id) {
    description createdAt priority priorityLabel
    creator { displayName avatarUrl }
    assignee { displayName avatarUrl }
    labels { nodes { name color } }
    projectMilestone { name }
    comments(first: $comments, orderBy: createdAt) {
      nodes { id body createdAt url user { displayName avatarUrl } }
      pageInfo { hasNextPage }
    }
  }
}`

const LINEAR_LINK = `mutation RamuLink($issue: String!, $url: String!, $title: String) {
  attachmentLinkURL(issueId: $issue, url: $url, title: $title) { success }
}`

/** Workflow state types Linear counts as finished. */
const LINEAR_DONE = ['completed', 'canceled']

/** Issues assigned to the person or in a team they are in. */
const linearMine = {
  or: [{ assignee: { isMe: { eq: true } } }, { team: { members: { some: { isMe: { eq: true } } } } }],
}

/** The person's issues that have every word in their title or description, or the identifier searched for. */
function linearSearch({ query, state }: TrackerSearch) {
  const words = query.split(/\s+/).filter(Boolean)
  const text = {
    and: words.map((word) => ({
      or: [{ title: { containsIgnoreCase: word } }, { description: { containsIgnoreCase: word } }],
    })),
  }
  const [, team, number] = /^([a-z][a-z0-9]*)-(\d{1,9})$/i.exec(query) ?? []
  return {
    and: [
      linearMine,
      team ? { or: [text, { team: { key: { eqIgnoreCase: team } }, number: { eq: Number(number) } }] } : text,
      ...(state === 'all' ? [] : [{ state: { type: state === 'open' ? { nin: LINEAR_DONE } : { in: LINEAR_DONE } } }]),
    ],
  }
}

async function linearQuery(key: TrackerKey, fetcher: typeof fetch, query: string, variables: Record<string, unknown>) {
  // A personal API key goes in the header as it is; Linear takes `Bearer` only for OAuth tokens.
  const answer = record(
    await call(
      fetcher,
      'Linear',
      new URL(LINEAR_API),
      { method: 'POST', headers: { Authorization: key.token }, body: { query, variables } },
      key.token,
    ),
  )
  const errors = Array.isArray(answer.errors) ? answer.errors : []
  if (errors.length) {
    const first = record(errors[0])
    if (string(record(first.extensions).code) === 'AUTHENTICATION_ERROR') throw new KeyRefused('Linear')
    throw new Error(`Linear: ${string(first.message).slice(0, 200) || 'the request failed.'}`)
  }
  return record(answer.data)
}

/** Linear's answer as tracker issues; a node without an identifier, title or address is skipped. */
export function parseLinearIssues(data: Record<string, unknown>): TrackerIssue[] {
  const viewer = string(record(data.viewer).id)
  const nodes = record(data.issues).nodes
  return (Array.isArray(nodes) ? nodes : []).flatMap((value) => {
    const node = record(value)
    const key = string(node.identifier)
    const title = string(node.title)
    const url = string(node.url)
    if (!key || !title || !url.startsWith('https://')) return []
    const state = record(node.state)
    const team = record(node.team)
    const project = string(record(node.project).name)
    return [
      {
        key,
        title,
        url,
        status: string(state.name),
        state: LINEAR_DONE.includes(string(state.type)) ? ('closed' as const) : ('open' as const),
        updatedAt: time(node.updatedAt),
        project: project || string(team.name),
        projectAliases: [string(team.name), string(team.key)].filter(Boolean),
        body: string(node.description),
        assignedToMe: !!viewer && string(record(node.assignee).id) === viewer,
      },
    ]
  })
}

const linearPerson = (value: unknown): IssuePerson | null => {
  const name = string(record(value).displayName)
  const avatarUrl = string(record(value).avatarUrl)
  return name ? { name, ...(avatarUrl ? { avatarUrl } : {}) } : null
}
const nodesOf = (value: unknown) => {
  const { nodes } = record(value)
  return Array.isArray(nodes) ? nodes.map(record) : []
}

/** Linear's answer for one issue, whose texts are Markdown already. */
export function parseLinearDetail(data: Record<string, unknown>): IssueDetail {
  const issue = record(data.issue)
  const assignee = linearPerson(issue.assignee)
  return {
    body: string(issue.description),
    author: linearPerson(issue.creator),
    createdAt: time(issue.createdAt),
    assignees: assignee ? [assignee] : [],
    labels: nodesOf(issue.labels).map((label) => ({
      name: string(label.name),
      ...(string(label.color) ? { color: string(label.color).replace(/^#/, '') } : {}),
    })),
    milestone: string(record(issue.projectMilestone).name) || null,
    // Linear calls an issue without one "No priority".
    priority: issue.priority ? string(issue.priorityLabel) || null : null,
    comments: nodesOf(issue.comments).map((comment) => ({
      id: string(comment.id),
      author: linearPerson(comment.user),
      body: string(comment.body),
      at: time(comment.createdAt),
      url: string(comment.url) || null,
    })),
    more: record(record(issue.comments).pageInfo).hasNextPage === true,
  }
}

const linear: Tracker = {
  label: 'Linear',
  description: 'Your Linear issues in Issues, pull requests linked on them, and Linear’s tools for threads.',
  keywords: ['issues', 'tracker', 'project management'],
  key: {
    id: 'token',
    label: 'Linear API key',
    env: 'LINEAR_API_KEY',
    kind: 'token',
    page: 'https://linear.app/settings/account/security',
    scope: 'Make a personal API key. Read and Write lets Ramu link pull requests on issues.',
    pattern: '^lin_api_',
  },
  // Linear's MCP server takes the same personal API key as its GraphQL API, so one key gives both.
  servers: { linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${LINEAR_API_KEY}' } } },
  skills: {},
  async check(key, fetcher) {
    const data = await linearQuery(key, fetcher, 'query { viewer { name email } }', {})
    const viewer = record(data.viewer)
    return string(viewer.email) || string(viewer.name) || 'Linear'
  },
  async issues(key, fetcher, cursor) {
    const data = await linearQuery(key, fetcher, LINEAR_ISSUES, {
      first: TRACKER_PAGE,
      after: cursor.token,
      filter: {
        and: [
          linearMine,
          { state: { type: cursor.state === 'open' ? { nin: LINEAR_DONE } : { in: LINEAR_DONE } } },
          ...(cursor.before < Number.MAX_SAFE_INTEGER ? [{ updatedAt: { lte: boundaryIso(cursor.before) } }] : []),
        ],
      },
    })
    const { hasNextPage, endCursor } = record(record(data.issues).pageInfo)
    return trackerPage(cursor, parseLinearIssues(data), hasNextPage === true ? string(endCursor) : null)
  },
  async search(key, fetcher, search, limit) {
    return parseLinearIssues(
      await linearQuery(key, fetcher, LINEAR_ISSUES, { first: Math.min(250, limit), filter: linearSearch(search) }),
    )
  },
  async issue(key, fetcher, issueKey) {
    return parseLinearDetail(await linearQuery(key, fetcher, LINEAR_ISSUE, { id: issueKey, comments: ISSUE_COMMENTS }))
  },
  async linkPullRequest(key, fetcher, issueKey, pr) {
    const data = await linearQuery(key, fetcher, LINEAR_LINK, {
      issue: issueKey,
      url: pr.url,
      title: `Pull request: ${pr.title}`.slice(0, 250),
    })
    if (record(data.attachmentLinkURL).success !== true) throw new Error(`Linear did not link the pull request.`)
  },
}

// ---- Jira ----

const JIRA_FIELDS = 'summary,status,project,updated,assignee,description'
/** Issues the person is assigned to, reported or watches. */
const JIRA_MINE = '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())'

function jiraSite(key: TrackerKey): URL {
  let site: URL
  try {
    site = new URL(key.fields.site ?? '')
  } catch {
    throw new Error('Add your Jira site, such as https://acme.atlassian.net.')
  }
  if (site.protocol !== 'https:') throw new Error('Your Jira site must be an https address.')
  return new URL(site.origin)
}

function jiraCall(
  key: TrackerKey,
  fetcher: typeof fetch,
  path: string,
  init: { method?: 'POST'; body?: unknown } = {},
) {
  const email = (key.fields.email ?? '').trim()
  if (!email) throw new Error('Add the email you sign in to Atlassian with.')
  const basic = Buffer.from(`${email}:${key.token}`).toString('base64')
  return call(
    fetcher,
    'Jira',
    new URL(path, jiraSite(key)),
    { ...init, headers: { Authorization: `Basic ${basic}` } },
    key.token,
  )
}

/** The plain text of an Atlassian Document Format value (Jira's descriptions), one line per block. */
export function adfText(value: unknown): string {
  if (typeof value === 'string') return value
  const node = record(value)
  if (node.type === 'text') return string(node.text)
  if (node.type === 'hardBreak') return '\n'
  const content = Array.isArray(node.content) ? node.content.map(adfText) : []
  const blocks = ['doc', 'listItem', 'bulletList', 'orderedList', 'blockquote', 'table', 'tableRow']
  return blocks.includes(string(node.type)) ? content.join('\n') : content.join('')
}

/** Jira's search answer as tracker issues; an issue without a key or summary is skipped. */
export function parseJiraIssues(answer: unknown, site: string, me: string): TrackerIssue[] {
  const issues = record(answer).issues
  return (Array.isArray(issues) ? issues : []).flatMap((value) => {
    const issue = record(value)
    const fields = record(issue.fields)
    const key = string(issue.key)
    const title = string(fields.summary)
    if (!key || !title) return []
    const status = record(fields.status)
    const project = record(fields.project)
    return [
      {
        key,
        title,
        url: `${site}/browse/${encodeURIComponent(key)}`,
        status: string(status.name),
        state: string(record(status.statusCategory).key) === 'done' ? ('closed' as const) : ('open' as const),
        updatedAt: time(fields.updated),
        project: string(project.name),
        projectAliases: [string(project.key)].filter(Boolean),
        body: adfText(fields.description).trim(),
        assignedToMe: !!me && string(record(fields.assignee).accountId) === me,
      },
    ]
  })
}

/** Whose each Jira token is, kept for an hour: it changes only with the token, and every list read needs it. */
const jiraAccounts = new Map<string, { at: number; id: Promise<string> }>()
const JIRA_ACCOUNT_TTL = 60 * 60_000

function jiraAccountId(key: TrackerKey, fetcher: typeof fetch): Promise<string> {
  const id = createHash('sha256')
    .update(JSON.stringify([key.token, key.fields]))
    .digest('hex')
  const kept = jiraAccounts.get(id)
  if (kept && Date.now() - kept.at < JIRA_ACCOUNT_TTL) return kept.id
  const read = jiraCall(key, fetcher, '/rest/api/3/myself').then((me) => string(record(me).accountId))
  jiraAccounts.set(id, { at: Date.now(), id: read })
  // A failed read is asked again next time.
  read.catch(() => {
    if (jiraAccounts.get(id)?.id === read) jiraAccounts.delete(id)
  })
  return read
}

/** One page of a Jira query, and Jira's own continuation of it. */
async function jiraSearch(
  key: TrackerKey,
  fetcher: typeof fetch,
  jql: string,
  limit: number,
  me: string,
  token: string | null = null,
) {
  const query = new URLSearchParams({
    jql,
    fields: JIRA_FIELDS,
    maxResults: String(Math.min(TRACKER_PAGE, limit)),
    ...(token ? { nextPageToken: token } : {}),
  })
  const answer = await jiraCall(key, fetcher, `/rest/api/3/search/jql?${query}`)
  return {
    issues: parseJiraIssues(answer, jiraSite(key).origin, me),
    next: record(answer).isLast === true ? null : string(record(answer).nextPageToken) || null,
  }
}

/**
 * The person's issues that have every word, or the key searched for. Jira's text search reads punctuation as its own
 * syntax, so only letters and digits go; null when that leaves nothing to search.
 */
function jiraSearchClause(query: string): string | null {
  const words = query.match(/[\p{L}\p{N}_]+/gu)?.slice(0, 8)
  return words ? words.map((word) => `text ~ "${word}*"`).join(' AND ') : null
}

async function jiraSearchIssues(
  key: TrackerKey,
  fetcher: typeof fetch,
  { query, state }: TrackerSearch,
  limit: number,
  me: string,
) {
  const only = state === 'all' ? '' : ` AND statusCategory ${state === 'open' ? '!=' : '='} Done`
  const search = async (clause: string) =>
    (await jiraSearch(key, fetcher, `${JIRA_MINE} AND ${clause}${only} ORDER BY updated DESC`, limit, me)).issues
  const text = jiraSearchClause(query)
  const [keyed, found] = await Promise.all([
    // Jira refuses a key that does not exist, which only means nothing has it.
    /^[a-z][a-z0-9_]*-\d+$/i.test(query) ? search(`key = "${query.toUpperCase()}"`).catch(() => []) : [],
    text ? search(text) : [],
  ])
  return [...keyed, ...found.filter((issue) => !keyed.some((entry) => entry.key === issue.key))]
}

const jiraPerson = (value: unknown): IssuePerson | null => {
  const name = string(record(value).displayName)
  return name ? { name } : null
}

/** Jira's answers for one issue and its latest comments. */
export function parseJiraDetail(answer: unknown, commentAnswer: unknown, address: string): IssueDetail {
  const fields = record(record(answer).fields)
  const assignee = jiraPerson(fields.assignee)
  const found = record(commentAnswer)
  const comments = Array.isArray(found.comments) ? found.comments.map(record) : []
  const versions = Array.isArray(fields.fixVersions)
    ? fields.fixVersions.map((entry) => string(record(entry).name))
    : []
  return {
    body: adfMarkdown(fields.description),
    author: jiraPerson(fields.reporter),
    createdAt: time(fields.created),
    assignees: assignee ? [assignee] : [],
    labels: (Array.isArray(fields.labels) ? fields.labels : [])
      .filter((name) => string(name))
      .map((name) => ({ name })),
    milestone: versions.filter(Boolean).join(', ') || null,
    priority: string(record(fields.priority).name) || null,
    comments: comments.map((comment) => ({
      id: string(comment.id),
      author: jiraPerson(comment.author),
      body: adfMarkdown(comment.body),
      at: time(comment.created),
      url: `${address}?focusedCommentId=${encodeURIComponent(string(comment.id))}`,
    })),
    more: Number(found.total) > comments.length,
  }
}

const JIRA_DETAIL_FIELDS = 'description,reporter,created,assignee,labels,priority,fixVersions'

const jira: Tracker = {
  label: 'Jira',
  description: 'Your Jira issues in Issues, pull requests linked on them, and Atlassian’s tools for threads.',
  keywords: ['issues', 'tracker', 'atlassian', 'project management'],
  key: {
    id: 'token',
    label: 'Atlassian API token',
    env: 'JIRA_API_TOKEN',
    kind: 'token',
    page: 'https://id.atlassian.com/manage-profile/security/api-tokens',
    scope: 'Jira Cloud: your site, the email you sign in with and an API token.',
    fields: [
      { id: 'site', label: 'Jira site, such as acme.atlassian.net', env: 'JIRA_SITE', kind: 'url' },
      { id: 'email', label: 'Atlassian email', env: 'JIRA_EMAIL' },
    ],
  },
  // Atlassian's MCP server signs in with the Atlassian account; an API token reaches it only where an organization
  // admin allows that, so the tools take their own sign-in and the token reads issues.
  servers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' } },
  accounts: [{ server: 'atlassian', label: 'Atlassian account for tools' }],
  skills: {},
  async check(key, fetcher) {
    const me = record(await jiraCall(key, fetcher, '/rest/api/3/myself'))
    if (!string(me.accountId)) throw new Error('Jira did not say whose token this is. Check the site address.')
    return string(me.emailAddress) || string(me.displayName) || key.fields.email || 'Jira'
  },
  async issues(key, fetcher, cursor) {
    const me = await jiraAccountId(key, fetcher)
    // Jira reads a written time in the account's own time zone, so the boundary is said as minutes ago, rounded to
    // include it; what was listed before it is left out again.
    const minutes = Math.floor((Date.now() - cursor.before) / 60_000) - 1
    const bound = minutes > 0 ? ` AND updated <= "-${minutes}m"` : ''
    const only = `statusCategory ${cursor.state === 'open' ? '!=' : '='} Done`
    const page = await jiraSearch(
      key,
      fetcher,
      `${JIRA_MINE} AND ${only}${bound} ORDER BY updated DESC`,
      TRACKER_PAGE,
      me,
      cursor.token,
    )
    return trackerPage(cursor, page.issues, page.next)
  },
  async search(key, fetcher, search, limit) {
    return jiraSearchIssues(key, fetcher, search, limit, await jiraAccountId(key, fetcher))
  },
  async issue(key, fetcher, issueKey) {
    const id = encodeURIComponent(issueKey)
    const [issue, comments] = await Promise.all([
      jiraCall(key, fetcher, `/rest/api/3/issue/${id}?fields=${JIRA_DETAIL_FIELDS}`),
      jiraCall(key, fetcher, `/rest/api/3/issue/${id}/comment?orderBy=-created&maxResults=${ISSUE_COMMENTS}`),
    ])
    return parseJiraDetail(issue, comments, `${jiraSite(key).origin}/browse/${id}`)
  },
  async linkPullRequest(key, fetcher, issueKey, pr) {
    // A remote link keyed by the pull request's address: posting it again updates the same link.
    await jiraCall(key, fetcher, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/remotelink`, {
      method: 'POST',
      body: { globalId: pr.url, object: { url: pr.url, title: `Pull request: ${pr.title}`.slice(0, 250) } },
    })
  },
}

export const TRACKERS: Record<BuiltInTracker, Tracker> = { jira, linear }
