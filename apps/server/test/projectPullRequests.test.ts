import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NO_PROJECT, type AgentSessionInfo } from '@ramu/shared/types'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import type { AgentService } from '../src/agent'
import type { PullRequestIndex } from '../src/background/pullRequestIndex'
import { registerPullRequestTools } from '../src/background/pullRequestTools'
import { PullRequestWrites } from '../src/background/pullRequestWrites'
import { openDb, type Db } from '../src/db'
import { repositoryReach } from '../src/workspace/agentRepositories'
import { conversationThreadKey } from '../src/workspace/channelThreads'
import { ChatContextService } from '../src/workspace/chatContext'
import * as forge from '../src/workspace/forge'
import { git } from '../src/workspace/git'
import { PROJECT_PREFIX, Workspace } from '../src/workspace/workspace'

vi.mock('../src/workspace/forge', () => ({
  listPullRequests: vi.fn(),
  pullRequestStatus: vi.fn(),
  serviceOf: vi.fn(async () => 'github'),
  repositoryAccount: vi.fn(async () => ({ login: 'me' })),
  commentOnPullRequest: vi.fn(async () => 'IC_1'),
}))
vi.mock('../src/workspace/git', async (actual) => ({ ...(await actual<object>()), git: vi.fn() }))

const linkTo = (name: string) => `https://github.com/acme/${name}/pull/7`
const pullRequest = (name: string) => ({
  number: 7,
  title: `Fix ${name}`,
  url: linkTo(name),
  state: 'open',
  author: 'me',
  group: 'mine',
  headBranch: 'fix',
  baseBranch: 'main',
})

let dir: string
let db: Db
let ws: Workspace
const ids: Record<string, string> = {}
/** Which identity each repository acts as; empty while there is only one. */
let owners: Record<string, string>
let login: string[]
const guard = vi.fn(async (_place: string, _cwd: string, _action: string) => {})
const watchCreated = vi.fn(async () => {})
const link = vi.fn()

const nameOf = (cwd: string) => cwd.split('/').at(-1)!
const thread = (id: string, projectId: string) =>
  db
    .prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, ?, ?, 'current', 'idle', 0)",
    )
    .run(id, projectId, id)
const context = (...names: string[]) =>
  new ChatContextService(db).set(
    'project',
    names.map((name) => ({ kind: 'repository', id: ids[name]! })),
    async (path) => path,
  )

beforeEach(() => {
  vi.clearAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'ramu-project-pulls-'))
  db = openDb(':memory:')
  ws = new Workspace(db, join(dir, 'worktrees'))
  for (const name of ['api', 'web', 'client-site']) {
    mkdirSync(join(dir, name, '.git'), { recursive: true })
    const project = ws.createProject(name, join(dir, name))
    ids[name] = project.id
    if (!ws.listRepositories(project.id).length)
      db.prepare('INSERT INTO repositories (id, project_id, name, root) VALUES (?, ?, ?, ?)').run(
        `repo-${name}`,
        project.id,
        name,
        join(dir, name),
      )
  }
  owners = {}
  login = ['work', 'client']
  thread('project', NO_PROJECT)
  thread('api-thread', ids['api']!)
  db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)').run(
    conversationThreadKey('project'),
    JSON.stringify({ channelId: IN_APP_CHAT_ID, conversationId: 'c' }),
  )
  vi.mocked(git).mockImplementation(async (cwd) => `origin\tgit@github.com:acme/${nameOf(cwd)}.git (push)\n`)
  vi.mocked(forge.listPullRequests).mockImplementation(
    async (cwd) => ({ service: 'github', viewer: 'me', pullRequests: [pullRequest(nameOf(cwd))] }) as never,
  )
  vi.mocked(forge.pullRequestStatus).mockImplementation(
    async (cwd) => ({ availability: 'ready', pullRequest: pullRequest(nameOf(cwd)) }) as never,
  )
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function tools(taskId = 'project', access = 'full') {
  const session = {
    id: `s-${taskId}`,
    taskId,
    parentId: null,
    covers: [taskId === 'project' ? join(dir, 'chat') : join(dir, 'api')],
    settings: { access },
  } as unknown as AgentSessionInfo
  const agents = {
    get: () => session,
    eventsOfKinds: () => [],
    pullRequestWritesShown: () => {},
    requestPermission: async () => true,
  } as unknown as AgentService
  const writes = new PullRequestWrites(ws, agents, () => {}, guard)
  const identityOf = (id: string | null) => {
    const identity = Object.keys(owners).length ? (owners[id ?? ''] ?? 'work') : null
    return identity ? { id: identity, name: identity } : null
  }
  writes.reach = (entry) =>
    repositoryReach(db, ws, { identityOf, loginAllowed: (id) => login.includes(identityOf(id)?.id ?? 'work') }, entry)
  const create = vi.fn(async (place: string, repoId: string) => ({
    availability: 'ready' as const,
    pullRequest: pullRequest(ws.getBinding(place, repoId).repoName) as never,
  }))
  const handlers = new Map<string, (input: object, extra: object) => Promise<any>>()
  registerPullRequestTools(
    { registerTool: (name: string, _: unknown, run: never) => handlers.set(name, run) } as never,
    session.id,
    writes,
    agents,
    ws,
    { withAnswers: (pr: unknown) => pr, link, linksOf: () => [] } as unknown as PullRequestIndex,
    { status: () => ({ sessionId: null, threads: [] }), watch: vi.fn(), watchCreated },
    {
      draft: async () => ({ title: '', body: '', base: 'main', branch: 'fix', issue: null }) as never,
      create,
    },
  )
  const call = async (name: string, input: object = {}) => {
    const out = await handlers.get(name)!(input, { signal: new AbortController().signal })
    return out.isError ? { error: out.content[0].text as string } : JSON.parse(out.content[0].text)
  }
  return { call, create, writes }
}
const listed = (found: { repository: string }[]) => found.map(({ repository }) => repository)

it('lists the pull requests of a project’s Context, or of the repository named', async () => {
  const { call } = tools()
  expect(await call('pull_request_list')).toEqual([])
  await context('api', 'web')
  expect(listed(await call('pull_request_list'))).toEqual(['api', 'web'])
  expect(listed(await call('pull_request_list', { repository: 'client-site' }))).toEqual(['client-site'])
})

it('finds a pull request by its link alone, and by repository#number', async () => {
  const { call, writes } = tools()
  expect(await writes.place('s', linkTo('web'))).toMatchObject({
    taskId: `${PROJECT_PREFIX}${ids['web']}`,
    repoName: 'web',
    number: 7,
  })
  expect(await writes.place('s', 'api#7')).toMatchObject({ repoName: 'api' })
  await expect(writes.place('s', '#7')).rejects.toThrow(/full link, or name a repository/)
  await context('api', 'web')
  await expect(writes.place('s', '#7')).rejects.toThrow(/several repositories here \(api, web\).*api#7/)
  expect((await call('pull_request_link', { pullRequest: 'https://github.com/acme/other/pull/7' })).error).toBeTruthy()
})

it('writes as the repository’s account, checked against that repository’s identity', async () => {
  const { call, writes } = tools()
  expect(await call('pull_request_comment', { pullRequest: linkTo('web'), body: 'Thanks' })).toMatchObject({
    state: 'posted',
  })
  expect(guard).toHaveBeenCalledWith(`${PROJECT_PREFIX}${ids['web']}`, join(dir, 'web'), expect.any(String))
  // One that waits is posted later from the same folder.
  const waiting = tools('project', 'edits')
  const asked = await waiting.call('pull_request_comment', { pullRequest: linkTo('api'), body: 'Later' })
  expect(asked.state).toBe('waiting')
  await writes.post(asked.cardId)
  expect(forge.commentOnPullRequest).toHaveBeenLastCalledWith(join(dir, 'api'), linkTo('api'), 'Later')
})

it('opens a pull request from the repository named, linked to and followed by the project', async () => {
  await context('api', 'web')
  const { call, create } = tools()
  const text = { title: 'Fix', body: 'Fixes it' }
  expect((await call('pull_request_open', text)).error).toBe('Pass repository, one of: api, web.')
  expect(await call('pull_request_open', { ...text, repository: 'web' })).toMatchObject({ opened: true })
  const { repoId } = ws.listBindings(`${PROJECT_PREFIX}${ids['web']}`)[0]!
  expect(create).toHaveBeenCalledWith(`${PROJECT_PREFIX}${ids['web']}`, repoId, expect.objectContaining(text))
  expect(link).toHaveBeenCalledWith('project', repoId, expect.objectContaining({ url: linkTo('web') }))
  expect(watchCreated).toHaveBeenCalledWith('project', join(dir, 'web'), repoId, expect.anything())
})

it('keeps another identity’s pull requests apart unless the project was given the repository', async () => {
  owners = { [ids['client-site']!]: 'client' }
  const { writes } = tools()
  await expect(writes.place('s', linkTo('client-site'))).rejects.toThrow(/another identity \(client\)/)
  await context('client-site')
  expect(await writes.place('s', linkTo('client-site'))).toMatchObject({ repoName: 'client-site' })
  login = ['work']
  await expect(writes.place('s', linkTo('client-site'))).rejects.toThrow(/login is not one of client/)
})

it('leaves an ordinary thread on its own checkout', async () => {
  const { call, writes } = tools('api-thread')
  expect(listed(await call('pull_request_list'))).toEqual(['api'])
  expect(await writes.place('s', '7')).toMatchObject({ taskId: 'api-thread', repoName: 'api' })
  expect(await writes.place('s', linkTo('api'))).toMatchObject({ taskId: 'api-thread' })
  expect(await writes.place('s', linkTo('web'))).toMatchObject({ repoName: 'web' })
})
