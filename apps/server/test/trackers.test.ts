import { startCursor } from '@ramu/shared/listPages'
import { describe, expect, it, vi } from 'vitest'
import { TRACKERS, adfText } from '../src/connectors/trackers'

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

/** The requests a fake service received: address, headers and parsed body. */
function fake(answer: (url: URL, body: Record<string, unknown> | null) => Response) {
  const calls: { url: URL; headers: Record<string, string>; body: Record<string, unknown> | null; method: string }[] =
    []
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    calls.push({ url, headers: init?.headers as Record<string, string>, body, method: init?.method ?? 'GET' })
    return answer(url, body)
  })
  return { fetcher, calls }
}

const LINEAR_KEY = { token: 'lin_api_secret', fields: {} }

const linearNode = (overrides: Record<string, unknown> = {}) => ({
  identifier: 'ENG-12',
  title: 'Faster builds',
  url: 'https://linear.app/acme/issue/ENG-12/faster-builds',
  description: 'Builds take ten minutes.',
  updatedAt: '2026-11-30T10:00:00.000Z',
  state: { name: 'In Progress', type: 'started' },
  assignee: { id: 'me' },
  team: { key: 'ENG', name: 'Engineering' },
  project: null,
  ...overrides,
})

describe('Linear', () => {
  it('reads open issues assigned to the person or in their teams, with the key as it is', async () => {
    const { fetcher, calls } = fake(() =>
      json({
        data: {
          viewer: { id: 'me' },
          issues: {
            nodes: [
              linearNode(),
              linearNode({ identifier: 'ENG-13', assignee: { id: 'someone' }, project: { name: 'Web' } }),
              linearNode({ identifier: '', title: 'No key' }),
            ],
          },
        },
      }),
    )
    const { issues } = await TRACKERS.linear.issues(LINEAR_KEY, fetcher, startCursor('open'))
    expect(issues).toEqual([
      {
        key: 'ENG-12',
        title: 'Faster builds',
        url: 'https://linear.app/acme/issue/ENG-12/faster-builds',
        status: 'In Progress',
        state: 'open',
        updatedAt: Date.parse('2026-11-30T10:00:00.000Z'),
        project: 'Engineering',
        projectAliases: ['Engineering', 'ENG'],
        body: 'Builds take ten minutes.',
        assignedToMe: true,
      },
      expect.objectContaining({ key: 'ENG-13', project: 'Web', assignedToMe: false }),
    ])
    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call!.url.toString()).toBe('https://api.linear.app/graphql')
    // A personal API key is sent as it is, not as a bearer token.
    expect(call!.headers.Authorization).toBe('lin_api_secret')
    const filter = JSON.stringify((call!.body!.variables as Record<string, unknown>).filter)
    expect(filter).toContain('"isMe":{"eq":true}')
    expect(filter).toContain('"nin":["completed","canceled"]')
  })

  it('pages finished issues as their own list, from the time the last page stopped at', async () => {
    const { fetcher, calls } = fake(() =>
      json({
        data: {
          viewer: { id: 'me' },
          issues: {
            nodes: [linearNode({ identifier: 'ENG-1', state: { name: 'Done', type: 'completed' } })],
            pageInfo: { hasNextPage: true, endCursor: 'after-1' },
          },
        },
      }),
    )
    const first = await TRACKERS.linear.issues(LINEAR_KEY, fetcher, startCursor('closed'))
    expect(first.issues.map((issue) => [issue.key, issue.state])).toEqual([['ENG-1', 'closed']])
    expect(JSON.stringify(calls[0]!.body)).toContain('"in":["completed","canceled"]')
    expect(JSON.stringify(calls[0]!.body)).not.toContain('updatedAt":{')
    // The same issue comes back at the boundary and is not listed twice; Linear's own cursor then carries on.
    const second = await TRACKERS.linear.issues(LINEAR_KEY, fetcher, first.cursor!)
    expect(second.issues).toEqual([])
    expect(JSON.stringify(calls[1]!.body)).toContain('"updatedAt":{"lte":')
    await TRACKERS.linear.issues(LINEAR_KEY, fetcher, second.cursor!)
    expect(calls[2]!.body!.variables).toMatchObject({ after: 'after-1' })
  })

  it('says to sign in again when Linear refuses the key', async () => {
    const { fetcher } = fake(() =>
      json({ errors: [{ message: 'Authentication required', extensions: { code: 'AUTHENTICATION_ERROR' } }] }, 400),
    )
    await expect(TRACKERS.linear.check(LINEAR_KEY, fetcher)).rejects.toThrow(/Linear refused the saved key/)
    const { fetcher: unauthorized } = fake(() => json({}, 401))
    await expect(TRACKERS.linear.check(LINEAR_KEY, unauthorized)).rejects.toThrow(/refused the saved key/)
  })

  it('names the account a key belongs to', async () => {
    const { fetcher } = fake(() => json({ data: { viewer: { name: 'Ada', email: 'ada@acme.test' } } }))
    expect(await TRACKERS.linear.check(LINEAR_KEY, fetcher)).toBe('ada@acme.test')
  })

  it('links a pull request on an issue by its identifier', async () => {
    const { fetcher, calls } = fake(() => json({ data: { attachmentLinkURL: { success: true } } }))
    await TRACKERS.linear.linkPullRequest(LINEAR_KEY, fetcher, 'ENG-12', {
      url: 'https://github.com/acme/api/pull/3',
      title: 'Faster builds',
    })
    expect(calls[0]!.body!.query).toContain('attachmentLinkURL')
    expect(calls[0]!.body!.variables).toEqual({
      issue: 'ENG-12',
      url: 'https://github.com/acme/api/pull/3',
      title: 'Pull request: Faster builds',
    })
  })
})

const JIRA_KEY = { token: 'atl-secret', fields: { site: 'https://acme.atlassian.net', email: 'ada@acme.test' } }

const jiraIssue = (overrides: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) => ({
  id: '10001',
  key: 'WEB-7',
  fields: {
    summary: 'Broken link',
    status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
    project: { key: 'WEB', name: 'Website' },
    updated: '2026-12-01T08:00:00.000+0000',
    assignee: { accountId: 'acc-1' },
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'The footer link ' },
            { type: 'text', text: '404s.' },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Since Monday.' }] },
      ],
    },
    ...fields,
  },
  ...overrides,
})

describe('Jira', () => {
  it('reads the person’s open issues with Basic auth and maps their fields', async () => {
    const { fetcher, calls } = fake((url) =>
      url.pathname.endsWith('/myself')
        ? json({ accountId: 'acc-1', emailAddress: 'ada@acme.test' })
        : json({
            issues: [
              jiraIssue(),
              jiraIssue(
                { key: 'WEB-8' },
                { assignee: null, status: { name: 'Done', statusCategory: { key: 'done' } } },
              ),
              jiraIssue({ key: '' }),
            ],
            isLast: true,
          }),
    )
    const { issues } = await TRACKERS.jira.issues(JIRA_KEY, fetcher, startCursor('open'))
    expect(issues).toEqual([
      {
        key: 'WEB-7',
        title: 'Broken link',
        url: 'https://acme.atlassian.net/browse/WEB-7',
        status: 'In Review',
        state: 'open',
        updatedAt: Date.parse('2026-12-01T08:00:00.000+0000'),
        project: 'Website',
        projectAliases: ['WEB'],
        body: 'The footer link 404s.\nSince Monday.',
        assignedToMe: true,
      },
      expect.objectContaining({ key: 'WEB-8', state: 'closed', assignedToMe: false }),
    ])
    const search = calls.find((call) => call.url.pathname === '/rest/api/3/search/jql')!
    expect(search.url.origin).toBe('https://acme.atlassian.net')
    expect(search.url.searchParams.get('jql')).toBe(
      '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND statusCategory != Done ORDER BY updated DESC',
    )
    expect(search.headers.Authorization).toBe(`Basic ${Buffer.from('ada@acme.test:atl-secret').toString('base64')}`)
    expect(calls.filter((call) => call.url.pathname === '/rest/api/3/search/jql')).toHaveLength(1)
  })

  it('asks whose token it is once, not on every list read', async () => {
    const key = { ...JIRA_KEY, token: 'another-secret' }
    const { fetcher, calls } = fake((url) =>
      url.pathname.endsWith('/myself') ? json({ accountId: 'acc-2' }) : json({ issues: [], isLast: true }),
    )
    await TRACKERS.jira.issues(key, fetcher, startCursor('open'))
    await TRACKERS.jira.issues(key, fetcher, startCursor('closed'))
    expect(calls.filter((call) => call.url.pathname.endsWith('/myself'))).toHaveLength(1)
    const jql = calls.flatMap((call) => call.url.searchParams.get('jql') ?? [])
    expect(jql).toHaveLength(2)
    expect(jql[1]).toContain('statusCategory = Done ORDER BY')
  })

  it('reads one page at a time, the next from the minute the last one stopped at', async () => {
    const updated = Date.now() - 90 * 60_000
    const { fetcher, calls } = fake((url) =>
      url.pathname.endsWith('/myself')
        ? json({ accountId: 'acc-1' })
        : json({
            issues: [jiraIssue({ key: 'WEB-1' }, { updated: new Date(updated).toISOString() })],
            nextPageToken: 'next',
            isLast: false,
          }),
    )
    const searches = () => calls.filter((call) => call.url.pathname === '/rest/api/3/search/jql')
    const first = await TRACKERS.jira.issues(JIRA_KEY, fetcher, startCursor('open'))
    expect(searches()).toHaveLength(1)
    const second = await TRACKERS.jira.issues(JIRA_KEY, fetcher, first.cursor!)
    // Jira takes a relative time in whole minutes, so the bound is rounded towards now and the row read again dropped.
    expect(searches()[1]!.url.searchParams.get('jql')).toContain('AND updated <= "-89m" ORDER BY')
    expect(second.issues).toEqual([])
    await TRACKERS.jira.issues(JIRA_KEY, fetcher, second.cursor!)
    expect(searches()[2]!.url.searchParams.get('nextPageToken')).toBe('next')
  })

  it('refuses a missing email or a site that is not https, before calling', async () => {
    const { fetcher } = fake(() => json({}))
    await expect(
      TRACKERS.jira.check({ token: 'x', fields: { site: 'https://acme.atlassian.net' } }, fetcher),
    ).rejects.toThrow(/email/)
    await expect(
      TRACKERS.jira.check({ token: 'x', fields: { site: 'http://acme.atlassian.net', email: 'a@b.c' } }, fetcher),
    ).rejects.toThrow(/https/)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('says to sign in again when Jira refuses the token, without the token in the message', async () => {
    const { fetcher } = fake(() => json({ message: 'atl-secret is wrong' }, 401))
    await expect(TRACKERS.jira.check(JIRA_KEY, fetcher)).rejects.toThrow(/Jira refused the saved key/)
    const { fetcher: failing } = fake(() => new Response('atl-secret broke', { status: 500 }))
    const error = await TRACKERS.jira.check(JIRA_KEY, failing).catch((caught: Error) => caught)
    expect(String(error)).not.toContain('atl-secret')
  })

  it('links a pull request on an issue as a remote link keyed by its address', async () => {
    const { fetcher, calls } = fake(() => json({ id: 1 }, 201))
    await TRACKERS.jira.linkPullRequest(JIRA_KEY, fetcher, 'WEB-7', {
      url: 'https://github.com/acme/web/pull/9',
      title: 'Fix the footer',
    })
    expect(calls[0]!.method).toBe('POST')
    expect(calls[0]!.url.toString()).toBe('https://acme.atlassian.net/rest/api/3/issue/WEB-7/remotelink')
    expect(calls[0]!.body).toEqual({
      globalId: 'https://github.com/acme/web/pull/9',
      object: { url: 'https://github.com/acme/web/pull/9', title: 'Pull request: Fix the footer' },
    })
  })

  it('reads Atlassian Document Format as plain text', () => {
    expect(
      adfText({
        type: 'doc',
        content: [
          { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'text', text: 'one' }] }] },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }],
          },
        ],
      }),
    ).toBe('one\na\nb')
  })
})

describe('searching the built-in trackers', () => {
  it('asks Linear for every word, or the identifier, in the state shown', async () => {
    const { fetcher, calls } = fake(() => json({ data: { viewer: { id: 'me' }, issues: { nodes: [linearNode()] } } }))
    const search = { query: 'ENG-12', state: 'open' as const }
    expect(await TRACKERS.linear.search(LINEAR_KEY, fetcher, search, 100)).toHaveLength(1)
    expect(calls).toHaveLength(1)
    const filter = JSON.stringify((calls[0]!.body!.variables as Record<string, unknown>).filter)
    expect(filter).toContain('"title":{"containsIgnoreCase":"ENG-12"}')
    expect(filter).toContain('"number":{"eq":12}')
    expect(filter).toContain('"isMe":{"eq":true}')
    expect(filter).toContain('"nin":["completed","canceled"]')
  })

  it('sends Jira only the words, so what is typed stays inside the person’s own issues', async () => {
    const { fetcher, calls } = fake((url) =>
      url.pathname.endsWith('/myself') ? json({ accountId: 'me' }) : json({ issues: [], isLast: true }),
    )
    const key = { token: 'jira-search-token', fields: { site: 'https://acme.atlassian.net', email: 'a@acme.test' } }
    await TRACKERS.jira.search(key, fetcher, { query: 'login") OR (project = "X', state: 'all' }, 100)
    const jql = calls.at(-1)!.url.searchParams.get('jql')!
    expect(jql).toContain('text ~ "login*" AND text ~ "OR*" AND text ~ "project*" AND text ~ "X*"')
    expect(jql.startsWith('(assignee = currentUser()')).toBe(true)
    expect(jql).not.toContain('statusCategory')
  })
})
