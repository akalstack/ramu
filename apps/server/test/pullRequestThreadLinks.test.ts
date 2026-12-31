import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentSessionInfo, PullRequestInfo, PullRequestWrite, Task } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
import { ranIn } from '../src/agent/shellPushes'
import { linkPastWork } from '../src/background/pullRequestPastWork'
import { PullRequestIndex } from '../src/background/pullRequestIndex'
import { PullRequestWatchService } from '../src/background/pullRequestWatches'
import { PullRequestWrites } from '../src/background/pullRequestWrites'
import { openDb, type Db } from '../src/db'
import * as forge from '../src/workspace/forge'
import { Workspace } from '../src/workspace/workspace'

vi.mock('../src/workspace/forge', async (original) => ({
  ...(await original<typeof forge>()),
  listPullRequests: vi.fn(),
  pullRequestStatus: vi.fn(),
  serviceOf: vi.fn(async () => 'bitbucket'),
  resolvedAccountChoice: vi.fn(async () => null),
  resolvedConnectionId: vi.fn(async () => null),
  reviewThreads: vi.fn(async () => []),
  pullRequestConversation: vi.fn(async () => [{ id: 'c1', threadId: 't1' }]),
  replyToThread: vi.fn(async () => 'c2'),
  updatePullRequest: vi.fn(),
  submitReview: vi.fn(),
}))

const URL = 'https://bitbucket.org/acme/app/pull-requests/165'
const reply: PullRequestWrite = { kind: 'reply', threadId: 't1', body: 'Fixed.' }
let dir: string, db: Db, ws: Workspace
let index: PullRequestIndex, watches: PullRequestWatchService, writes: PullRequestWrites
let sessions: Record<string, AgentSessionInfo>
let tasks: Record<string, Task>
let pr: PullRequestInfo & { author: string; group: string }
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, name: string) => {
  writeFileSync(join(cwd, name), name)
  git(cwd, 'add', '.')
  git(cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', name)
}
/** A thread with a checkout of its own on `branch`. */
const thread = (id: string, branch: string, patch: Partial<Task> = {}) => {
  const cwd = join(dir, id)
  git(join(dir, 'app'), 'worktree', 'add', '-q', '--no-track', '-b', branch, cwd, 'origin/main')
  tasks[id] = { id, title: id, status: 'idle', lastActiveAt: 1, ...patch } as Task
  sessions[id] = { id: `s-${id}`, taskId: id, state: 'idle', covers: [cwd], settings: { access: 'full' } } as never
  return cwd
}
const linked = (id: string) => index.linksOf(tasks[id]!).map(({ url, role }) => [url, role])
const follower = () => watches.heldBy(URL)

beforeEach(() => {
  vi.clearAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'ramu-pr-links-'))
  git(dir, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
  git(dir, 'init', '-q', '-b', 'main', 'app')
  const app = join(dir, 'app')
  commit(app, 'one')
  git(app, 'remote', 'add', 'origin', join(dir, 'origin.git'))
  git(app, 'push', '-q', 'origin', 'main')
  // The pull request has a commit of its own; a new thread's branch starts from main, without it.
  git(app, 'checkout', '-q', '-b', 'theirs')
  commit(app, 'started')
  git(app, 'push', '-q', 'origin', 'theirs:ramu/finish')
  git(app, 'checkout', '-q', 'main')
  git(app, 'fetch', '-q')
  git(app, 'remote', 'add', 'web', 'git@bitbucket.org:acme/app.git')
  tasks = {}
  sessions = {}
  db = openDb(':memory:')
  ws = new Workspace(db, dir)
  const bindingOf = (id: string) => ({
    taskId: id,
    repoId: 'app',
    repoName: 'app',
    cwd: join(dir, tasks[id] ? id : 'app'),
    mode: 'worktree',
    taskBranch: 'x',
  })
  vi.spyOn(ws, 'getTask').mockImplementation((id) => tasks[id]!)
  vi.spyOn(ws, 'findTask').mockImplementation((id) => tasks[id] ?? null)
  vi.spyOn(ws, 'taskStatus').mockImplementation((id) => tasks[id]!.status)
  vi.spyOn(ws, 'listTasks').mockImplementation(() => Object.values(tasks))
  vi.spyOn(ws, 'listBindings').mockImplementation((id) => [bindingOf(id)] as never)
  // A project has no checkout of its own: it works through the repository's folder.
  vi.spyOn(ws, 'checkoutOf').mockImplementation(
    (id) => (id === 'project' ? { ...bindingOf('main'), cwd: join(dir, 'app') } : bindingOf(id)) as never,
  )
  const agents = {
    get: (id: string) => Object.values(sessions).find((session) => session.id === id)!,
    list: (id: string) => (sessions[id] ? [sessions[id]] : []),
    queued: () => [],
    eventsOfKinds: () => [],
    pullRequestWritesShown: () => {},
  } as unknown as AgentService
  pr = {
    number: 165,
    title: 'Finish it',
    url: URL,
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'ramu/finish',
    reviewDecision: null,
    checks: [],
    author: 'me',
    group: 'mine',
  }
  vi.mocked(forge.pullRequestStatus).mockImplementation(async (_cwd, url) => ({
    availability: 'ready',
    pullRequest: url === URL ? pr : null,
  }))
  vi.mocked(forge.listPullRequests).mockImplementation(
    async () => ({ availability: 'ready', viewer: 'me', pullRequests: [pr] }) as never,
  )
  index = new PullRequestIndex(ws, agents, () => {})
  watches = new PullRequestWatchService(db, ws, agents, () => {})
  watches.index = index
  writes = new PullRequestWrites(
    ws,
    agents,
    () => {},
    async () => {},
  )
  writes.worked = (sessionId, cwd, repoId, url) => watches.work(agents.get(sessionId).taskId, cwd, repoId, url)
})
afterEach(async () => {
  await watches.stop()
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

it('links and follows a pull request a thread pushes to from a branch of another name', async () => {
  const cwd = thread('new', 'feat/finish')
  commit(cwd, 'two')
  await watches.watchPush('new', cwd, 'app')
  expect(linked('new')).toEqual([])
  git(cwd, 'push', '-q', '-f', 'origin', 'HEAD:ramu/finish')
  await watches.watchPush('new', cwd, 'app')
  expect(linked('new')).toEqual([[URL, 'author']])
  expect(index.forTask(tasks.new!)).toMatchObject({ number: 165, state: 'open' })
  expect(follower()).toBe('s-new')
})

it('leaves someone else’s pull request, and a push to the thread’s own branch, alone', async () => {
  const cwd = thread('new', 'feat/finish')
  // Both branches are at this commit; the thread's own is the one it pushed.
  git(cwd, 'push', '-q', 'origin', 'HEAD:feat/finish')
  await watches.watchPush('new', cwd, 'app')
  expect(linked('new')).toEqual([])
  pr.group = 'review'
  commit(cwd, 'two')
  git(cwd, 'push', '-q', '-f', 'origin', 'HEAD:ramu/finish')
  await watches.watchPush('new', cwd, 'app')
  expect(linked('new')).toEqual([])
})

it('links by an author’s write that went out, also after the thread moved to another provider', async () => {
  const cwd = thread('new', 'feat/finish')
  expect(await writes.request('s-new', URL, reply)).toMatchObject({ state: 'posted', work: 'linked' })
  expect(linked('new')).toEqual([[URL, 'author']])
  // Its branch is not checked out here yet, so nothing is delivered into a checkout without it.
  expect(follower()).toBeNull()
  sessions.new = { ...sessions.new!, id: 's-next' }
  commit(cwd, 'two')
  git(cwd, 'push', '-q', '-f', 'origin', 'HEAD:ramu/finish')
  const update: PullRequestWrite = { kind: 'update', update: { body: 'All of it.' } }
  expect(await writes.request('s-next', URL, update)).toMatchObject({ work: 'followed' })
  expect(follower()).toBe('s-next')
  expect(await writes.request('s-next', URL, { ...reply, body: 'And this.' })).not.toHaveProperty('work')
})

it('does not link for a write that waits, failed, was only a comment, or is a review of someone else’s', async () => {
  thread('new', 'feat/finish')
  sessions.new!.settings.access = 'auto' as never
  const waiting = await writes.request('s-new', URL, reply)
  expect(waiting.state).toBe('waiting')
  expect(linked('new')).toEqual([])
  vi.mocked(forge.replyToThread).mockRejectedValueOnce(new Error('No.'))
  await writes.post(waiting.cardId)
  expect(linked('new')).toEqual([])
  // Posted by the person from its card, it is the thread's work.
  await writes.post(waiting.cardId)
  expect(linked('new')).toEqual([[URL, 'author']])
  thread('reviewer', 'feat/review')
  Object.assign(pr, { author: 'ana', group: 'review' })
  await writes.request('s-reviewer', URL, reply)
  expect(linked('reviewer')).toEqual([])
})

it('keeps a pull request off a thread the person took it from, until it is linked on purpose', async () => {
  thread('new', 'feat/finish')
  index.link('new', 'app', { url: URL, number: 165, role: 'author' })
  index.unlink('new', URL)
  expect(await writes.request('s-new', URL, reply)).not.toHaveProperty('work')
  expect(linked('new')).toEqual([])
  index.link('new', 'app', { url: URL, number: 165, role: 'author' })
  expect(linked('new')).toHaveLength(1)
})

it('moves the messages from a done thread to the new one, and never takes them from one at work', async () => {
  const old = thread('old', 'feat/old')
  git(old, 'push', '-q', '-f', 'origin', 'HEAD:ramu/finish')
  await watches.work('old', old, 'app', URL)
  expect(follower()).toBe('s-old')
  const cwd = thread('new', 'feat/finish')
  await writes.request('s-new', URL, reply)
  expect(linked('new')).toHaveLength(1)
  expect(follower()).toBe('s-old')
  tasks.old!.doneAt = 1
  expect(await watches.work('new', cwd, 'app', URL)).toBe('followed')
  expect(follower()).toBe('s-new')
  // One watch is left, so one message; the done thread keeps the pull request as its history.
  expect(ws.getAppState<unknown[]>('pull-request-watches', [])).toHaveLength(1)
  expect(linked('old')).toHaveLength(1)
})

it('leaves a pull request with the thread working on it when its project answers or merges for it', async () => {
  thread('new', 'feat/finish')
  tasks.project = { id: 'project', title: 'App', status: 'idle', lastActiveAt: 1 } as Task
  expect(await watches.work('project', join(dir, 'app'), 'app', URL)).toBe('linked')
  index.unlink('project', URL)
  tasks.second = { ...tasks.project, id: 'project' }
  await watches.work('new', join(dir, 'new'), 'app', URL)
  ws.setAppState('pull-request-unlinked', {})
  const fresh = new PullRequestIndex(ws, {} as AgentService, () => {})
  watches.index = fresh
  expect(await watches.work('project', join(dir, 'app'), 'app', URL)).toBeNull()
})

it('finds the pull request a thread was started for in its subject', async () => {
  thread('new', 'feat/finish')
  const numberOf = async (subject: string) => (await writes.placeOfSubject('new', subject))?.number
  for (const subject of ['pr:165', 'pr:#165', 'pr:app-165', 'pr:App#165', URL, `pr:${URL}`])
    expect(await numberOf(subject), subject).toBe(165)
  for (const subject of [
    'pr:other-165',
    'review:165',
    'issue 165',
    'https://bitbucket.org/acme/site/pull-requests/165',
  ])
    expect(await numberOf(subject), subject).toBeUndefined()
})

it('links threads to what they wrote on before, once, leaving out archived and unlinked ones', async () => {
  for (const id of ['first', 'second', 'gone', 'unlinked']) thread(id, `feat/${id}`)
  const worked = writes.worked
  writes.worked = async () => null
  for (const id of ['first', 'gone', 'unlinked', 'second']) await writes.request(`s-${id}`, URL, reply)
  writes.worked = worked
  tasks.gone!.status = 'archived'
  index.unlink('unlinked', URL)
  const agents = { get: (id: string) => Object.values(sessions).find((session) => session.id === id)! } as AgentService
  vi.mocked(forge.pullRequestStatus).mockRejectedValueOnce(new Error('offline'))
  await linkPastWork(ws, agents, writes, watches)
  expect(linked('second')).toEqual([])
  await linkPastWork(ws, agents, writes, watches)
  expect(['first', 'second', 'gone', 'unlinked'].map((id) => linked(id).length)).toEqual([1, 1, 0, 0])
  index.forget('first')
  await linkPastWork(ws, agents, writes, watches)
  expect(linked('first')).toEqual([])
})

it('knows which of a thread’s checkouts a push ran in', () => {
  expect(ranIn('git push', '/w/app', '/w/app')).toBe(true)
  expect(ranIn('git push', '/w/site', '/w/app')).toBe(false)
  expect(ranIn('cd ../site && git push', '/w/site', '/w/app')).toBe(true)
  expect(ranIn('git -C "/w/site" push origin HEAD', '/w/site', '/w/app')).toBe(true)
  expect(ranIn('cd ../site-old && git push', '/w/site', '/w/app')).toBe(false)
})
