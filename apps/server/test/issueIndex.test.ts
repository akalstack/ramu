import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NO_PROJECT,
  type Project,
  type PullRequestSummary,
  type Repository,
  type Task,
  type TaskPullRequest,
} from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { IssueIndex, trackerIssueOf, type IssuePullRequests, type IssueSources } from '../src/background/issueIndex'
import type { ConnectorIssueRow } from '../src/connectors/service'
import type { ForgeTrackerIssue } from '../src/workspace/forge/trackerIssues'
import { issueDetails } from '../src/workspace/forge'
import type { IssueDetail, IssuePage, IssuePageFilter } from '@ramu/shared/issues'
import type { PageEnd } from '@ramu/shared/cursorPager'
import { advanceCursor, startCursor, type ListCursor } from '@ramu/shared/listPages'

vi.mock('../src/workspace/forge', async (actual) => ({
  ...(await actual<typeof import('../src/workspace/forge')>()),
  issueDetails: vi.fn(),
}))

let db: Db, ws: Workspace, root: string
let projects: Project[], repositories: Repository[], tasks: Task[]
let sources: IssueSources & {
  repository: ReturnType<typeof vi.fn>
  involved: ReturnType<typeof vi.fn>
  connectorIssues: ReturnType<typeof vi.fn>
}
let known: { repoId: string; pr: PullRequestSummary }[]
let threadPulls: Record<string, TaskPullRequest[]>

const githubIssue = (overrides: Partial<ForgeTrackerIssue>): ForgeTrackerIssue => ({
  number: 12,
  repository: 'acme/api',
  title: 'Crash on start',
  url: 'https://github.com/acme/api/issues/12',
  state: 'open',
  status: 'Open',
  assignees: [],
  updatedAt: 100,
  body: 'It crashes.',
  ...overrides,
})

const detail = (overrides: Partial<IssueDetail> = {}): IssueDetail => ({
  body: '## Steps',
  author: { name: 'ada' },
  createdAt: 1,
  assignees: [],
  labels: [],
  milestone: null,
  priority: null,
  comments: [],
  more: false,
  ...overrides,
})

const task = (id: string, title: string, projectId = 'api') =>
  ({ id, title, projectId, status: 'idle', lastActiveAt: 1 }) as Task

const pull = (overrides: Partial<PullRequestSummary>) =>
  ({
    number: 3,
    title: 'Change',
    url: 'https://github.com/acme/api/pull/3',
    state: 'open',
    headBranch: 'feature',
    ...overrides,
  }) as PullRequestSummary

beforeEach(() => {
  db = openDb(':memory:')
  root = mkdtempSync(join(tmpdir(), 'ramu-issues-'))
  mkdirSync(join(root, '.git'))
  ws = new Workspace(db, root)
  projects = [
    { id: 'api', name: 'api', root, createdAt: 1 },
    { id: 'web', name: 'Web', root: null, createdAt: 1, aliases: ['frontend'] },
  ]
  repositories = [{ id: 'repo-api', projectId: 'api', name: 'api', root } as Repository]
  tasks = []
  known = []
  threadPulls = {}
  vi.spyOn(ws, 'listProjects').mockImplementation(() => projects)
  vi.spyOn(ws, 'listRepositories').mockImplementation((id?: string) =>
    repositories.filter((repo) => repo.projectId === id),
  )
  vi.spyOn(ws, 'getRepository').mockImplementation((id: string) => repositories.find((repo) => repo.id === id)!)
  vi.spyOn(ws, 'listTasks').mockImplementation(() => tasks)
  vi.spyOn(ws, 'getTask').mockImplementation((id: string) => {
    const found = tasks.find((entry) => entry.id === id)
    if (!found) throw new Error('No such thread.')
    return found
  })
  sources = {
    service: vi.fn(async () => 'github' as const),
    repository: vi.fn(async () => ({
      viewer: 'ada',
      name: 'acme/api',
      issues: [githubIssue({ assignees: ['Ada'] })],
    })),
    involved: vi.fn(async () => ({
      viewer: 'ada',
      issues: [
        githubIssue({}),
        githubIssue({
          number: 7,
          repository: 'other/lib',
          url: 'https://github.com/other/lib/issues/7',
          title: 'Docs',
          updatedAt: 50,
        }),
      ],
    })),
    connectors: vi.fn(() => [{ id: 'built-in:linear', label: 'Linear', tracker: 'linear' as const }]),
    githubSearch: vi.fn(async () => ({ viewer: 'ada', issues: [] })),
    githubIssue: vi.fn(async () => null),
    gitlabSearch: vi.fn(async () => ({ viewer: 'ada', issues: [] })),
    forgeDetail: vi.fn(async () => null),
    connectorDetail: vi.fn(async () => detail({ body: 'Builds are slow.' })),
    connectorSearch: vi.fn(async () => []),
    connectorIssues: listed([
      {
        id: 'lin-1',
        key: 'ENG-4',
        title: 'Faster builds',
        url: 'https://linear.test/acme/issue/ENG-4',
        status: 'In Progress',
        updatedAt: 300,
        project: 'Frontend',
        body: 'Builds are slow.',
        closed: null,
        assignedToMe: true,
      },
      {
        id: 'lin-2',
        key: 'ENG-5',
        title: 'Old work',
        url: 'https://linear.test/acme/issue/ENG-5',
        status: 'Done',
        state: 'closed',
        updatedAt: 200,
        project: 'Unknown',
        body: '',
        closed: null,
        assignedToMe: true,
      },
    ]),
  }
})

afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const pulls = (): IssuePullRequests => ({
  known: () => known,
  linksOf: (entry) => threadPulls[entry.id] ?? [],
})
/** A connector that has only these issues, each given in its own state's list. */
const listed = (rows: ConnectorIssueRow[]) =>
  vi.fn(async (_id: string, { state }: ListCursor) => ({
    issues: rows.filter((row) => (row.state ?? 'open') === state),
    cursor: null as ListCursor | null,
  }))
const index = () => new IssueIndex(ws, sources, pulls())

describe('Work → Issues', () => {
  it('is unavailable with no tracker connected', async () => {
    sources.service = vi.fn(async () => null)
    sources.connectors = vi.fn(() => [])
    const list = await index().list({})
    expect(list).toMatchObject({ available: false, trackers: [], issues: [], total: 0 })
  })

  it('merges GitHub and a connector into one list, newest first, mapping each to its project', async () => {
    const list = await index().list({ state: 'all' })
    expect(list.available).toBe(true)
    expect(list.trackers.map((tracker) => tracker.id)).toEqual(['github', 'linear'])
    expect(list.issues.map((issue) => [issue.key, issue.state, issue.projectId, issue.assignedToMe])).toEqual([
      ['ENG-4', 'open', 'web', true],
      ['ENG-5', 'closed', null, true],
      // Read from its repository and again from the search: listed once, assigned and in its project.
      ['acme/api#12', 'open', 'api', true],
      ['other/lib#7', 'open', null, false],
    ])
    expect(list.issues.find((issue) => issue.key === 'acme/api#12')).toMatchObject({ repoId: 'repo-api', number: 12 })
    expect(list.projects).toEqual([
      { id: 'api', name: 'api' },
      { id: 'web', name: 'Web' },
    ])
    // One search per GitHub account, however many repositories it signs in to.
    expect(sources.involved).toHaveBeenCalledTimes(1)
  })

  it('filters by tracker, project, state and assignment, and pages', async () => {
    const issues = index()
    expect((await issues.list({})).issues.map((issue) => issue.key)).toEqual(['ENG-4', 'acme/api#12', 'other/lib#7'])
    expect((await issues.list({ tracker: 'github' })).issues.map((issue) => issue.key)).toEqual([
      'acme/api#12',
      'other/lib#7',
    ])
    expect((await issues.list({ projectId: 'web' })).issues.map((issue) => issue.key)).toEqual(['ENG-4'])
    expect((await issues.list({ state: 'closed' })).issues.map((issue) => issue.key)).toEqual(['ENG-5'])
    expect((await issues.list({ mine: true })).issues.map((issue) => issue.key)).toEqual(['ENG-4', 'acme/api#12'])
    const page = await issues.list({ limit: 2, page: 1 })
    expect(page.total).toBe(3)
    expect(page.issues.map((issue) => issue.key)).toEqual(['other/lib#7'])
  })

  it('reads Jira and Linear beside the repositories instead of after them', async () => {
    const order: string[] = []
    const repository = sources.repository.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
    sources.repository.mockImplementation(async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push('repository answered')
      return repository(...args)
    })
    const connectorIssues = sources.connectorIssues.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
    sources.connectorIssues.mockImplementation(async (...args: unknown[]) => {
      order.push('connector')
      return connectorIssues(...args)
    })
    const list = await index().list({ state: 'all' })
    expect(order[0]).toBe('connector')
    expect(order).toContain('repository answered')
    expect(list.issues.map((issue) => issue.key)).toContain('ENG-4')
  })

  it('sends what has answered while a slow tracker is still read, then the rest, asking each tracker once', async () => {
    const answers: (() => void)[] = []
    const linear = sources.connectorIssues.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
    sources.connectorIssues.mockImplementation(async (...args: unknown[]) => {
      await new Promise<void>((resolve) => answers.push(resolve))
      return linear(...args)
    })
    const issues = index()
    let part = await issues.listPart({ state: 'all' }, false, null)
    while (part.list.issues.length < 2) part = await issues.listPart({ state: 'all' }, false, part.next)
    expect(part.list.issues.map((issue) => issue.key)).toEqual(['acme/api#12', 'other/lib#7'])
    expect(part.list.reading?.map((tracker) => tracker.name)).toEqual(['Linear'])
    answers.forEach((answer) => answer())
    while (part.next) part = await issues.listPart({ state: 'all' }, false, part.next)
    expect(part.list.issues.map((issue) => issue.key)).toContain('ENG-4')
    expect(part.list.reading).toBeUndefined()
    for (const source of [sources.repository, sources.involved]) expect(source).toHaveBeenCalledTimes(1)
    // Its open issues and its finished ones are a list each.
    expect(sources.connectorIssues).toHaveBeenCalledTimes(2)
  })

  it('searches an account it knows beside the repositories instead of after them', async () => {
    const issues = index()
    await issues.list({ state: 'all' })
    sources.involved.mockClear()
    let answerRepository = () => {}
    const answered = new Promise<void>((resolve) => (answerRepository = resolve))
    const repository = sources.repository.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
    sources.repository.mockImplementation(async (...args: unknown[]) => {
      await answered
      return repository(...args)
    })
    const list = issues.list({ state: 'all' }, true)
    await vi.waitFor(() => expect(sources.involved).toHaveBeenCalledTimes(1))
    answerRepository()
    expect((await list).issues.map((issue) => issue.key)).toContain('other/lib#7')
    expect(sources.involved).toHaveBeenCalledTimes(1)
  })

  it('keeps listing the other trackers when one fails, and says which', async () => {
    sources.connectorIssues = vi.fn(async () => {
      throw new Error('Tracker token for Linear is not saved on this host.')
    })
    const list = await index().list({})
    expect(list.issues.map((issue) => issue.key)).toEqual(['acme/api#12', 'other/lib#7'])
    expect(list.errors).toEqual([{ tracker: 'linear', message: 'Tracker token for Linear is not saved on this host.' }])
  })

  it('reads the trackers again only after a minute or when asked', async () => {
    const issues = index()
    await issues.list({})
    await issues.list({})
    expect(sources.repository).toHaveBeenCalledTimes(1)
    await issues.list({}, true)
    expect(sources.repository).toHaveBeenCalledTimes(2)
  })

  it('links threads about an issue and their pull requests, and pull requests that name it', async () => {
    tasks = [
      task('started', 'Something else'),
      task('named', 'Look at ENG-4 first', 'web'),
      task('numbered', 'Work on issue #12: Crash on start'),
      task('elsewhere', 'Work on issue #12 in another project', 'web'),
    ]
    threadPulls = {
      started: [
        {
          repoId: 'repo-api',
          number: 9,
          title: 'Fix the crash',
          url: 'https://github.com/acme/api/pull/9',
          state: 'open',
        } as TaskPullRequest,
      ],
    }
    known = [
      {
        repoId: 'repo-api',
        pr: pull({ number: 4, url: 'https://github.com/acme/api/pull/4', headBranch: '12-crash' }),
      },
      { repoId: 'repo-api', pr: pull({ number: 5, url: 'https://github.com/acme/api/pull/5', title: 'ENG-4 cache' }) },
      { repoId: 'repo-other', pr: pull({ number: 6, url: 'https://github.com/x/y/pull/6', headBranch: '12-other' }) },
    ]
    const issues = index()
    await issues.attach('started', 'https://github.com/acme/api/issues/12')
    const list = await issues.list({})
    const crash = list.issues.find((issue) => issue.key === 'acme/api#12')!
    expect(crash.threads.map((thread) => thread.taskId)).toEqual(['started', 'numbered'])
    expect(crash.pullRequests.map((pr) => pr.number)).toEqual([9, 4])
    const builds = list.issues.find((issue) => issue.key === 'ENG-4')!
    expect(builds.threads.map((thread) => thread.taskId)).toEqual(['named'])
    expect(builds.pullRequests.map((pr) => pr.number)).toEqual([5])
  })

  it('starting a thread from an issue sets its brief, subject and pull request reference', async () => {
    tasks = [task('t1', 'Faster builds', 'web'), task('t2', 'Crash')]
    const issues = index()
    const brief = await issues.brief('https://linear.test/acme/issue/ENG-4')
    expect(brief.projectId).toBe('web')
    expect(brief.prompt).toContain('Work on ENG-4: Faster builds')
    expect(brief.prompt).toContain('<ramu-context>')
    expect(brief.prompt).toContain('Issue: https://linear.test/acme/issue/ENG-4')
    expect(brief.prompt).toContain('Builds are slow.')

    await issues.attach('t1', 'https://linear.test/acme/issue/ENG-4')
    expect(ws.getAppState('thread-subject:t1', null)).toBe('https://linear.test/acme/issue/ENG-4')
    expect(ws.getAppState('issue:t1', null)).toBeNull()
    expect(issues.referenceOf('t1')).toEqual({ key: 'ENG-4', url: 'https://linear.test/acme/issue/ENG-4' })

    // A forge issue's full text is read for the brief, and its link lets the pull request close it.
    vi.mocked(issueDetails).mockResolvedValue({ title: 'Crash on start', url: '', prompt: 'Work on issue #12' })
    expect(await issues.brief('https://github.com/acme/api/issues/12')).toEqual({
      prompt: 'Work on issue #12',
      projectId: 'api',
    })
    expect(issueDetails).toHaveBeenCalledWith(root, 12)
    await issues.attach('t2', 'https://github.com/acme/api/issues/12')
    expect(ws.getAppState('issue:t2', null)).toEqual({
      repoId: 'repo-api',
      number: 12,
      title: 'Crash on start',
      url: 'https://github.com/acme/api/issues/12',
    })
    await expect(issues.attach('t2', 'https://linear.test/acme/issue/ENG-99')).rejects.toThrow(/no longer listed/)
    await expect(issues.attach('gone', 'https://linear.test/acme/issue/ENG-4')).rejects.toThrow()
  })

  it('links a project to an issue only another host lists, and tells every client about it', async () => {
    const url = 'https://linear.test/other/issue/OPS-9'
    tasks = [
      { ...task('p1', 'Rotate keys', NO_PROJECT), channel: { id: 'in-app', name: 'Chat', inApp: true } } as Task,
      task('t1', 'Crash'),
    ]
    const issues = index()
    await issues.attach('p1', url, { url, key: 'OPS-9', tracker: 'linear' })
    await issues.attach('t1', 'https://github.com/acme/api/issues/12')
    const list = await issues.list({})
    expect(list.linked).toEqual([
      { url, threads: [{ taskId: 'p1', title: 'Rotate keys', project: true }] },
      { url: 'https://github.com/acme/api/issues/12', threads: [{ taskId: 't1', title: 'Crash' }] },
    ])
    expect(list.issues.find((issue) => issue.key === 'acme/api#12')!.threads).toEqual([
      { taskId: 't1', title: 'Crash' },
    ])
  })

  it('never takes a repository of the same path on another server for an issue’s own', async () => {
    vi.mocked(sources.service).mockResolvedValue('github')
    sources.repository.mockResolvedValue({ viewer: 'ada', name: 'acme/api', origin: 'git.acme.test', issues: [] })
    const list = await index().list({})
    expect(list.issues.find((issue) => issue.key === 'acme/api#12')!.projectId).toBeNull()
  })
})

describe('an opened issue', () => {
  it('is read in full from its own tracker, through a checkout on the service that has it', async () => {
    const issues = index()
    vi.mocked(sources.forgeDetail).mockResolvedValue(detail())
    // An issue in no repository here is read through a checkout signed in to the same service.
    expect((await issues.detail('https://github.com/other/lib/issues/7')).body).toBe('## Steps')
    expect(sources.forgeDetail).toHaveBeenCalledWith(root, 'github', 'other/lib', 7)
    expect((await issues.detail('https://linear.test/acme/issue/ENG-4')).body).toBe('Builds are slow.')
    expect(sources.connectorDetail).toHaveBeenCalledWith('linear', 'ENG-4')
    await expect(issues.detail('https://linear.test/acme/issue/ENG-99')).rejects.toThrow(/no longer listed/)
  })

  it('says why it could not be read, and still briefs a thread with what the list has', async () => {
    const issues = index()
    vi.mocked(sources.forgeDetail).mockRejectedValue(new Error('GitHub is away.'))
    await expect(issues.detail('https://github.com/other/lib/issues/7')).rejects.toThrow('GitHub is away.')
    expect((await issues.brief('https://github.com/other/lib/issues/7')).prompt).toContain('It crashes.')
    vi.mocked(sources.forgeDetail).mockResolvedValue(
      detail({ comments: [{ id: '1', author: { name: 'bo' }, body: 'Same here.', at: 2, url: null }] }),
    )
    const { prompt } = await issues.brief('https://github.com/other/lib/issues/7')
    expect(prompt).toContain('## Steps')
    expect(prompt).toContain('bo: Same here.')
  })
})

describe('Work → Issues past the first page', () => {
  /** 130 issues in the repository, newest change first, paged 50 at a time by the cursor's offset. */
  const many = Array.from({ length: 130 }, (_, index) =>
    githubIssue({
      number: 1000 - index,
      url: `https://github.com/acme/api/issues/${1000 - index}`,
      updatedAt: 10_000 - index,
    }),
  )
  const paged = (cursor?: ListCursor) => {
    const offset = Number(cursor?.token ?? 0)
    const issues = many.slice(offset, offset + 50)
    const next =
      offset + 50 < many.length
        ? { ...startCursor('open'), before: issues.at(-1)!.updatedAt, token: String(offset + 50) }
        : null
    return { viewer: 'ada', name: 'acme/api', issues, cursor: next }
  }

  beforeEach(() => {
    sources.repository = vi.fn(async (_root: string, _service: string, cursor?: ListCursor) => paged(cursor))
    sources.involved = vi.fn(async () => null)
    sources.connectors = vi.fn(() => [])
  })

  it('says more issues remain, and reads on when Load more asks for a larger page', async () => {
    const issues = index()
    const first = await issues.list({ limit: 50 })
    expect(first).toMatchObject({ total: 50, more: true })
    const larger = await issues.list({ limit: 120 })
    expect(larger.issues).toHaveLength(120)
    expect(larger.more).toBe(true)
    const all = await issues.list({ limit: 200 })
    expect(all.issues).toHaveLength(130)
    expect(all.more).toBe(false)
    expect(new Set(all.issues.map((issue) => issue.id)).size).toBe(130)
    expect(sources.repository).toHaveBeenCalledTimes(3)
  })

  it('reads the pages Load more reached again on a refresh', async () => {
    const issues = index()
    await issues.list({ limit: 200 })
    expect(sources.repository).toHaveBeenCalledTimes(3)
    const refreshed = await issues.list({ limit: 50 }, true)
    expect(sources.repository).toHaveBeenCalledTimes(6)
    expect(refreshed.total).toBe(130)
  })

  it('pages every tracker by its own cursor to the end, newest first, with nothing missed or repeated', async () => {
    // Three lists of different ages, one with many changed at the same moment, and more than one list could ask for.
    const at = (index: number, every: number) => 1_000_000 - (index < 60 ? 0 : index) * every
    const repository = Array.from({ length: 700 }, (_, index) =>
      githubIssue({ number: index, url: `https://github.com/acme/api/issues/${index}`, updatedAt: at(index, 3) }),
    )
    const elsewhere = Array.from({ length: 130 }, (_, index) =>
      githubIssue({
        number: index,
        repository: 'other/lib',
        url: `https://github.com/other/lib/issues/${index}`,
        updatedAt: at(index, 20),
      }),
    )
    const linear = Array.from({ length: 400 }, (_, index) => ({
      id: `lin-${index}`,
      key: `ENG-${index}`,
      title: 'Work',
      url: `https://linear.test/issue/ENG-${index}`,
      status: 'Todo',
      state: 'open' as const,
      updatedAt: at(index, 5),
      project: 'Web',
      body: '',
      closed: null,
      assignedToMe: false,
    }))
    const page = <Row extends { url: string; updatedAt: number }>(all: Row[], cursor = startCursor('open')) => {
      const offset = Number(cursor.token ?? 0)
      const from = all.filter((row) => row.updatedAt <= cursor.before)
      const read = advanceCursor(
        cursor,
        {
          rows: from.slice(offset, offset + 50).map((row) => ({ ...row, number: 0, key: row.url })),
          next: offset + 50 < from.length ? String(offset + 50) : null,
        },
        'updated',
        Infinity,
      )
      const kept = new Set(read.rows.map((row) => row.url))
      return { issues: from.filter((row) => kept.has(row.url)), cursor: read.cursor }
    }
    sources.repository = vi.fn(async (_root: string, _service: string, cursor?: ListCursor) => ({
      viewer: 'ada',
      name: 'acme/api',
      ...page(repository, cursor),
    }))
    sources.involved = vi.fn(async (_root: string, _service: string, cursor?: ListCursor) => ({
      viewer: 'ada',
      ...page(elsewhere, cursor),
    }))
    sources.connectors = vi.fn(() => [{ id: 'built-in:linear', label: 'Linear', tracker: 'linear' as const }])
    sources.connectorIssues = vi.fn(async (_id: string, cursor: ListCursor) => page(linear, cursor))
    const everything = [...repository, ...elsewhere, ...linear]
      .sort((a, b) => b.updatedAt - a.updatedAt || (a.url < b.url ? -1 : 1))
      .map((issue) => issue.url)

    const walk = async (issues: IssueIndex, filter: IssuePageFilter, restart = false) => {
      const first = await issues.list({ state: 'open', limit: 200 })
      const end = first.next!
      const urls = first.issues
        .filter((issue) => issue.updatedAt > end.at || (issue.updatedAt === end.at && issue.id <= end.id))
        .map((issue) => issue.url)
      for (let next: PageEnd | null = end; next;) {
        const read: IssuePage = await (restart ? index() : issues).page(filter, next.cursor, 50)
        urls.push(...read.issues.map((issue) => issue.url))
        next = read.next
      }
      return urls
    }
    expect(await walk(index(), { state: 'open' })).toEqual(everything)
    // A host that restarted holds nothing of the read a cursor came from, and carries on all the same.
    expect(await walk(index(), { state: 'open' }, true)).toEqual(everything)

    // With a filter only the lists that can hold its issues are read on.
    const issues = index()
    const first = await issues.list({ state: 'open', limit: 200 })
    sources.repository.mockClear()
    const only = await issues.page({ state: 'open', projects: ['web'] }, first.next!.cursor, 50)
    expect(only.issues.every((issue) => issue.tracker === 'linear')).toBe(true)
    expect(only.issues).toHaveLength(50)
    expect(sources.repository).not.toHaveBeenCalled()
    // One only a page reached opens without the list being read again.
    await expect(issues.find(only.issues.at(-1)!.id)).resolves.toMatchObject({ tracker: 'linear' })
  })

  it('says why a page could not be read, and carries on from the same place when asked again', async () => {
    const issues = index()
    const first = await issues.list({ limit: 50 })
    sources.repository.mockRejectedValueOnce(new Error('rate limited'))
    await expect(issues.page({ state: 'open' }, first.next!.cursor, 50)).rejects.toThrow('rate limited')
    const [again, twice] = await Promise.all([
      issues.page({ state: 'open' }, first.next!.cursor, 50),
      issues.page({ state: 'open' }, first.next!.cursor, 50),
    ])
    // The first page stopped at 951, which others may have changed at the same moment as.
    expect(again.issues[0]!.number).toBe(951)
    expect(twice).toEqual(again)
  })
})

describe('Work → Issues from the built-in Jira and Linear connectors', () => {
  const linearRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'https://linear.app/acme/issue/ENG-1',
    key: 'ENG-1',
    title: 'Faster builds',
    url: 'https://linear.app/acme/issue/ENG-1',
    status: 'In Progress',
    state: 'open' as const,
    updatedAt: 500,
    project: 'Engineering',
    projectAliases: ['Engineering', 'frontend'],
    body: '',
    closed: null,
    assignedToMe: true,
    ...overrides,
  })

  beforeEach(() => {
    sources.service = vi.fn(async () => null)
    sources.connectors = vi.fn(() => [{ id: 'built-in:linear', label: 'Linear', tracker: 'linear' as const }])
    sources.connectorIssues = listed([
      linearRow(),
      linearRow({ key: 'ENG-2', url: 'https://linear.app/acme/issue/ENG-2', state: 'closed' }),
    ])
  })

  it('lists a built-in tracker under its own name, mapping a team key to a project alias', async () => {
    const list = await index().list({})
    expect(list.trackers).toEqual([{ id: 'linear', kind: 'linear', name: 'Linear' }])
    expect(list.issues.map((issue) => [issue.tracker, issue.key, issue.projectId])).toEqual([
      ['linear', 'ENG-1', 'web'],
    ])
  })

  it('reads finished issues only when the filter asks for them, then keeps them for a minute', async () => {
    const issues = index()
    await issues.list({})
    expect(sources.connectorIssues.mock.calls).toEqual([['built-in:linear', startCursor('open')]])
    const closed = await issues.list({ state: 'closed' })
    expect(sources.connectorIssues).toHaveBeenLastCalledWith('built-in:linear', startCursor('closed'))
    expect(closed.issues.map((issue) => issue.key)).toEqual(['ENG-2'])
    // The tracker's own word for finished wins over the status text.
    expect(closed.issues[0]!.status).toBe('In Progress')
    await issues.list({})
    await issues.list({ state: 'all' })
    expect(sources.connectorIssues).toHaveBeenCalledTimes(3)
  })

  it('remembers which tracker issue a thread was started from, for linking its pull request', async () => {
    tasks = [task('t1', 'Faster builds', 'web')]
    const issues = index()
    await issues.list({})
    expect(trackerIssueOf(ws, 't1')).toBeNull()
    await issues.attach('t1', 'https://linear.app/acme/issue/ENG-1')
    expect(trackerIssueOf(ws, 't1')).toEqual({
      tracker: 'linear',
      name: 'Linear',
      key: 'ENG-1',
      url: 'https://linear.app/acme/issue/ENG-1',
    })
  })
})

describe('searching issues', () => {
  const old = githubIssue({
    number: 900,
    url: 'https://github.com/acme/api/issues/900',
    title: 'Ancient login bug',
    updatedAt: 5,
  })
  const found = (issues: ForgeTrackerIssue[], capped = false) => ({ viewer: 'ada', issues, capped })
  beforeEach(() => {
    sources.connectors = vi.fn(() => [])
    sources.repository = vi.fn(async () => ({ viewer: 'ada', name: 'acme/api', issues: [githubIssue({})] }))
  })

  it('asks the repositories and the account once each, and keeps the answer for a minute', async () => {
    sources.githubSearch = vi.fn(async (_root, names) => found(names ? [old] : []))
    const issues = index()
    await issues.list({})
    const [first, again] = await Promise.all([issues.search('login', 'open'), issues.search('Login', 'open')])
    expect(first.issues.map((issue) => [issue.key, issue.projectId])).toEqual([['acme/api#900', 'api']])
    expect(again.issues).toEqual(first.issues)
    expect(vi.mocked(sources.githubSearch).mock.calls.map((call) => call[1])).toEqual([['acme/api'], null])
    // The search reads no tracker again, and what it found can start a thread although the list never held it.
    expect(sources.repository).toHaveBeenCalledTimes(1)
    tasks = [task('t1', 'Login')]
    await issues.attach('t1', old.url)
    expect(sources.repository).toHaveBeenCalledTimes(1)
    await issues.search('login', 'open', true)
    expect(sources.githubSearch).toHaveBeenCalledTimes(4)
  })

  it('looks a number up in each repository and keeps only the state asked for', async () => {
    sources.githubIssue = vi.fn(async () => found([{ ...old, state: 'closed' as const }]))
    const issues = index()
    expect((await issues.search('#900', 'open')).issues).toEqual([])
    expect((await issues.search('#900', 'all')).issues.map((issue) => issue.number)).toEqual([900])
    expect(sources.githubIssue).toHaveBeenCalledWith(root, 900)
  })

  it('keeps the other matches when one service fails, asks it again next time and says a list was cut short', async () => {
    sources.githubSearch = vi.fn(async (_root, names) => {
      if (!names) throw new Error('rate limited')
      return found([old], true)
    })
    const issues = index()
    const list = await issues.search('login', 'open')
    expect(list.issues).toHaveLength(1)
    expect(list.errors).toEqual([{ tracker: 'github', message: 'rate limited' }])
    expect(list.capped).toEqual(['GitHub'])
    await issues.search('login', 'open')
    expect(sources.githubSearch).toHaveBeenCalledTimes(4)
  })

  it('searches GitLab projects and built-in trackers with the text and state', async () => {
    sources.service = vi.fn(async () => 'gitlab' as const)
    sources.connectors = vi.fn(() => [{ id: 'built-in:linear', label: 'Linear', tracker: 'linear' as const }])
    const issues = index()
    await issues.search('build', 'closed')
    expect(sources.gitlabSearch).toHaveBeenCalledWith(root, 'build', 'closed', true)
    expect(sources.connectorSearch).toHaveBeenLastCalledWith(
      'built-in:linear',
      { query: 'build', state: 'closed' },
      100,
    )
    expect(sources.githubSearch).not.toHaveBeenCalled()
  })
})
