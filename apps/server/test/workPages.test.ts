import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkArtifactPage, WorkPullFilter, WorkPullPage, WorkScope } from '@ramu/shared/chat/workPages'
import { DEFAULT_AGENT_SETTINGS, type Routine } from '@ramu/shared/types'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { testFolders } from './fixtures/artifactFolders'
import { openDb, type Db } from '../src/db'
import { InteractiveStore } from '../src/interactive/store'
import { PageStore } from '../src/interactive/pages'
import { createDispatcher, type Services } from '../src/ipc'
import { Workspace } from '../src/workspace/workspace'

type Link = {
  repoId: string
  draft: boolean
  stage: string
  url: string
  number: number
  title: string
  state: string
  checks?: string
  updatedAt?: number
}

let db: Db
let dispatcher: ReturnType<typeof createDispatcher>
let links: Record<string, Link[]>
let routines: Routine[]

beforeEach(() => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  links = {}
  routines = []
  const workspace = new Workspace(db, '/tmp/ramu-work-pages')
  dispatcher = createDispatcher({ userData: '/tmp/ramu-work-pages', native: async () => null, send() {} }, {
    workspace,
    pullRequestIndex: {
      linkedOf: (id: string) => links[id] ?? [],
      linksOf: ({ id }: { id: string }) => links[id] ?? [],
    },
    pages: new PageStore(db, new InteractiveStore(db, testFolders(), vi.fn(), vi.fn())),
    routines: { list: () => routines },
  } as unknown as Services)
  thread('chat', null, 'no-project')
  workspace.setAppState('channel-thread:chat', { id: 'ramu-chat', name: 'Ramu', inApp: true })
})
afterEach(() => {
  dispatcher.close()
  db.close()
})

function thread(id: string, doneAt: number | null = null, projectId = 'p') {
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at, done_at) VALUES (?, ?, ?, 'current', 'idle', 1, ?)",
  ).run(id, projectId, `Thread ${id}`, doneAt)
}
/** A thread the chat started. */
function started(id: string, doneAt: number | null = null) {
  thread(id, doneAt)
  db.prepare(
    "INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES (?, 'g', 'chat', ?, 1, 1)",
  ).run(`chat-${id}`, id)
}
const pull = (number: number, state = 'open', updatedAt?: number, more: Partial<Link> = {}): Link => ({
  url: `https://github.com/acme/api/pull/${number}`,
  number,
  title: `Change ${number}`,
  repoId: 'r',
  draft: false,
  stage: 'review-required',
  state,
  updatedAt,
  ...more,
})
const pulls = async (filter: WorkPullFilter = {}, cursor: string | null = null, limit = 50, scope: WorkScope = chat) =>
  (await dispatcher.invoke('work.pullRequests', [scope, filter, cursor, limit])) as WorkPullPage
const numbers = (page: WorkPullPage) => page.items.map((item) => item.pullRequest.number)
const chat = { chat: 'chat' }

it('lists the pull requests of every thread the chat started, however long ago it finished', async () => {
  for (let index = 1; index <= 120; index++) {
    started(`t${index}`, index)
    // Several of one moment, so a page ends in the middle of it.
    links[`t${index}`] = [pull(index, 'merged', 1000 + Math.floor(index / 9))]
  }
  started('late')
  links.late = [pull(500, 'open', 1), pull(501, 'closed', 5000)]
  thread('other')
  links.other = [pull(900)]
  const got: number[] = []
  let cursor: string | null = null
  do {
    const page = await pulls({}, cursor, 25)
    got.push(...numbers(page))
    cursor = page.next?.cursor ?? null
    // A newer one, added above what was read, does not shift what comes next.
    if (got.length === 25) links.late!.push(pull(502, 'merged', 9000))
  } while (cursor)
  expect(got.slice(0, 2)).toEqual([500, 501])
  expect(got).toHaveLength(122)
  expect(new Set(got).size).toBe(122)
})

it('searches and filters the whole list, and says which values it has', async () => {
  started('a')
  started('b', 7)
  links.a = [pull(1, 'open', 3, { checks: 'failure' }), pull(2, 'open', 2, { checks: 'success' })]
  links.b = [
    pull(3, 'merged', undefined, { checks: 'failure' }),
    pull(4, 'open', 1, { url: 'https://gitlab.com/acme/tools/web/-/merge_requests/4' }),
    // Linked by both: it stays with the first.
    pull(2, 'open', 2, { checks: 'success' }),
  ]
  const all = await pulls()
  expect(numbers(all)).toEqual([1, 2, 4, 3])
  expect(all.items[1]).toMatchObject({ threadId: 'a', threadTitle: 'Thread a' })
  expect(all.values).toEqual({
    states: ['open', 'merged'],
    checks: ['failure', 'success'],
    repositories: ['acme/api', 'acme/tools/web'],
  })
  expect(numbers(await pulls({ state: 'merged' }))).toEqual([3])
  // A merged one's checks are not shown, so they are not found either.
  expect(numbers(await pulls({ checks: 'failure' }))).toEqual([1])
  expect(numbers(await pulls({ repository: 'acme/tools/web' }))).toEqual([4])
  expect(numbers(await pulls({ query: 'thread b' }))).toEqual([4, 3])
  expect(await pulls({ query: 'nothing' })).toMatchObject({ items: [], next: null, total: 4 })
  await expect(pulls({}, 'not a cursor')).rejects.toThrow()
})

it('lists one thread’s own, and on another host those of the threads a chat elsewhere started there', async () => {
  thread('alone')
  links.alone = [pull(7)]
  expect(numbers(await pulls({}, null, 50, { chat: 'alone' }))).toEqual([7])
  expect(numbers(await pulls({}, null, 50, { roots: ['alone'] }))).toEqual([7])
  expect(numbers(await pulls({}, null, 50, {}))).toEqual([])
})

it('pages the artifacts and lists the routines of the same threads', async () => {
  started('old', 1)
  thread('other')
  const session = db.prepare(
    "INSERT INTO agent_sessions (id, task_id, provider, state, cwd, created_at) VALUES (?, ?, ?, ?, '/tmp', 1)",
  )
  session.run('s-old', 'old', 'claude-code', 'idle')
  session.run('s-other', 'other', 'claude-code', 'idle')
  const add = (id: string, sessionId: string, changed: number, pinned = 0) =>
    db
      .prepare(
        "INSERT INTO artifacts (id,kind,data,current_version,pinned,created_at,changed_at) VALUES (?,'page',?,1,?,0,?)",
      )
      .run(
        id,
        JSON.stringify({ title: `Page ${id}`, icon: '', projectId: null, sessionId, capabilities: {}, grants: {} }),
        pinned,
        changed,
      )
  add('a', 's-old', 3)
  add('b', 's-old', 2, 1)
  add('c', 's-old', 1)
  add('d', 's-other', 9)
  const read = (filter: object, cursor: string | null = null, limit = 50) =>
    dispatcher.invoke('work.artifacts', [chat, filter, cursor, limit]) as Promise<WorkArtifactPage>
  const first = await read({}, null, 2)
  expect(first).toMatchObject({
    items: [{ id: 'b' }, { id: 'a' }],
    total: 3,
    values: { pinned: true, kinds: ['page'] },
  })
  expect((await read({}, first.next!.cursor, 2)).items.map((item) => item.id)).toEqual(['c'])
  expect((await read({ pinned: true })).items.map((item) => item.id)).toEqual(['b'])
  expect((await read({ kind: 'doc' })).items).toEqual([])
  expect((await read({ query: 'page c' })).items.map((item) => item.id)).toEqual(['c'])

  const routine = (id: string, state: Routine['state'], place: Partial<Routine>): Routine => ({
    id,
    state,
    name: id,
    prompt: 'Look',
    projectId: 'p',
    timezone: 'UTC',
    rule: { kind: 'daily', time: '09:00' },
    missedPolicy: 'skip',
    settings: DEFAULT_AGENT_SETTINGS,
    nextRunAt: null,
    createdAt: 1,
    ...place,
  })
  routines = [
    routine('r1', 'paused', { sourceTaskId: 'old' }),
    routine('r2', 'active', { targetTaskId: 'chat' }),
    routine('r3', 'active', { sourceTaskId: 'other' }),
  ]
  expect(await dispatcher.invoke('work.routines', [chat])).toMatchObject([{ id: 'r2' }, { id: 'r1' }])
})

it('lets a person who may only look read them', () => {
  for (const method of ['work.pullRequests', 'work.artifacts', 'work.routines'])
    expect(viewerMayInvoke(method)).toBe(true)
})
