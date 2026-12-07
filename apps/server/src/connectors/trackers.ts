// Ramu's built-in Jira and Linear connectors. Each is an ordinary plugin manifest, written to a folder and read like
// any other, so its MCP server, key and card work as every plugin's do. What is built in is the rest: checking the
// key, reading the person's issues for Work → Issues and linking a pull request on an issue, through the service's own
// API with the saved key and no model.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RAMU_EXTENSION, type BuiltInTracker } from '@ramu/shared/plugins'
import type { IssueState } from '@ramu/shared/issues'
import { readBounded } from './bounded'

/** A built-in connector's saved key with its fields, as its credential slot keeps them. */
/** The service turned the key down: later reads say to sign in again, and a key being saved says to check it. */
export class KeyRefused extends Error {
  constructor(readonly service: string) {
    super(`${service} refused the saved key. Sign in again in Settings → Connectors and skills.`)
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

export interface TrackerRead {
  /** Finished issues too, changed in the last month, beside the open ones. */
  closed: boolean
  limit: number
}

interface Tracker {
  /** The service's name, as Work → Issues and the cards say it. */
  label: string
  /** The connector's manifest, in the same layout as a connector folder's `plugin.json`. */
  manifest: Record<string, unknown>
  /** Who the key belongs to; a key the service refuses throws a sentence the person can act on. */
  check(key: TrackerKey, fetcher: typeof fetch): Promise<string>
  issues(key: TrackerKey, fetcher: typeof fetch, read: TrackerRead): Promise<TrackerIssue[]>
  /** Puts a pull request's link on an issue, once: linking the same address again changes nothing. */
  linkPullRequest(
    key: TrackerKey,
    fetcher: typeof fetch,
    issueKey: string,
    pr: { url: string; title: string },
  ): Promise<void>
}

/** Closed issues kept beside the open ones when asked for: the last month's, at most this many. */
const CLOSED_LIMIT = 50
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

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const time = (value: unknown) => Date.parse(string(value)) || 0

// ---- Linear ----

const LINEAR_API = 'https://api.linear.app/graphql'

const LINEAR_ISSUES = `query RamuIssues($first: Int!, $filter: IssueFilter) {
  viewer { id }
  issues(first: $first, filter: $filter, orderBy: updatedAt) {
    nodes {
      identifier title url description updatedAt
      state { name type }
      assignee { id }
      team { key name }
      project { name }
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

const linear: Tracker = {
  label: 'Linear',
  manifest: {
    name: 'linear',
    version: '1',
    description: 'Your Linear issues in Work → Issues, pull requests linked on them, and Linear’s tools for threads.',
    author: { name: 'Ramu' },
    homepage: 'https://linear.app',
    // Linear's MCP server takes the same personal API key as its GraphQL API, so one key gives both.
    mcpServers: {
      linear: {
        type: 'http',
        url: 'https://mcp.linear.app/mcp',
        headers: { Authorization: 'Bearer ${LINEAR_API_KEY}' },
      },
    },
    extensions: {
      [RAMU_EXTENSION]: {
        credentials: [
          {
            id: 'token',
            label: 'Linear API key',
            env: 'LINEAR_API_KEY',
            kind: 'token',
            page: 'https://linear.app/settings/account/security',
            scope: 'Make a personal API key. Read and Write lets Ramu link pull requests on issues.',
            pattern: '^lin_api_',
          },
        ],
        keywords: ['issues', 'tracker', 'project management'],
      },
    },
  },
  async check(key, fetcher) {
    const data = await linearQuery(key, fetcher, 'query { viewer { name email } }', {})
    const viewer = record(data.viewer)
    return string(viewer.email) || string(viewer.name) || 'Linear'
  },
  async issues(key, fetcher, read) {
    const open = parseLinearIssues(
      await linearQuery(key, fetcher, LINEAR_ISSUES, {
        first: Math.min(250, Math.max(1, read.limit)),
        filter: { and: [linearMine, { state: { type: { nin: LINEAR_DONE } } }] },
      }),
    )
    if (!read.closed) return open
    const closed = parseLinearIssues(
      await linearQuery(key, fetcher, LINEAR_ISSUES, {
        first: CLOSED_LIMIT,
        filter: { and: [linearMine, { state: { type: { in: LINEAR_DONE } } }, { updatedAt: { gte: '-P30D' } }] },
      }),
    )
    return [...open, ...closed]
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

async function jiraSearch(key: TrackerKey, fetcher: typeof fetch, jql: string, limit: number, me: string) {
  const site = jiraSite(key).origin
  const found: TrackerIssue[] = []
  let next = ''
  // Jira gives at most 100 a page; two pages keep a read bounded.
  for (let page = 0; page < 2 && found.length < limit; page++) {
    const query = new URLSearchParams({
      jql,
      fields: JIRA_FIELDS,
      maxResults: String(Math.min(100, limit - found.length)),
      ...(next ? { nextPageToken: next } : {}),
    })
    const answer = await jiraCall(key, fetcher, `/rest/api/3/search/jql?${query}`)
    found.push(...parseJiraIssues(answer, site, me))
    next = string(record(answer).nextPageToken)
    if (!next || record(answer).isLast === true) break
  }
  return found.slice(0, limit)
}

const jira: Tracker = {
  label: 'Jira',
  manifest: {
    name: 'jira',
    version: '1',
    description: 'Your Jira issues in Work → Issues, pull requests linked on them, and Atlassian’s tools for threads.',
    author: { name: 'Ramu' },
    homepage: 'https://www.atlassian.com/software/jira',
    // Atlassian's MCP server signs in with the Atlassian account; an API token reaches it only where an organization
    // admin allows that, so the tools take their own sign-in and the token reads issues.
    mcpServers: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
    extensions: {
      [RAMU_EXTENSION]: {
        credentials: [
          {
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
        ],
        accounts: [{ server: 'atlassian', label: 'Atlassian account for tools' }],
        keywords: ['issues', 'tracker', 'atlassian', 'project management'],
      },
    },
  },
  async check(key, fetcher) {
    const me = record(await jiraCall(key, fetcher, '/rest/api/3/myself'))
    if (!string(me.accountId)) throw new Error('Jira did not say whose token this is. Check the site address.')
    return string(me.emailAddress) || string(me.displayName) || key.fields.email || 'Jira'
  },
  async issues(key, fetcher, read) {
    const me = string(record(await jiraCall(key, fetcher, '/rest/api/3/myself')).accountId)
    const open = await jiraSearch(
      key,
      fetcher,
      `${JIRA_MINE} AND statusCategory != Done ORDER BY updated DESC`,
      read.limit,
      me,
    )
    if (!read.closed) return open
    const closed = await jiraSearch(
      key,
      fetcher,
      `${JIRA_MINE} AND statusCategory = Done AND updated >= -30d ORDER BY updated DESC`,
      CLOSED_LIMIT,
      me,
    )
    return [...open, ...closed]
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

/** Writes a built-in connector's manifest into `dir`, ready to be read as a connector folder. */
export function writeTrackerFolder(dir: string, name: BuiltInTracker): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, 'plugin.json'), `${JSON.stringify(TRACKERS[name].manifest, null, 2)}\n`, { mode: 0o600 })
  return dir
}
