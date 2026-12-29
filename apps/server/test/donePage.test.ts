import { afterEach, beforeEach, expect, it } from 'vitest'
import type { DoneFilter } from '@ramu/shared/donePages'
import { doneOrder, type DoneCursor } from '@ramu/shared/doneThreads'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { createDispatcher, type Services } from '../src/ipc'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

let db: Db
let workspace: Workspace
let dispatcher: ReturnType<typeof createDispatcher>

beforeEach(() => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  workspace = new Workspace(db, '/tmp/ramu-done-page')
  dispatcher = createDispatcher({ userData: '/tmp/ramu-done-page', native: async () => null, send() {} }, {
    workspace,
    agents: { helperSummaries: () => new Map(), listByTask: () => new Map(), providerUses: () => new Map() },
  } as unknown as Services)
})
afterEach(() => {
  dispatcher.close()
  db.close()
})

const add = (id: string, doneAt: number | null, projectId = 'p', status = 'idle') =>
  db
    .prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at, done_at) VALUES (?, ?, ?, 'current', ?, 1, ?)",
    )
    .run(id, projectId, `Thread ${id}`, status, doneAt)
const link = (from: string, to: string) =>
  db
    .prepare(
      "INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES (?, 'g', ?, ?, 1, 1)",
    )
    .run(`${from}-${to}`, from, to)
const page = async (cursor: DoneCursor | null, limit: number, filter: DoneFilter = { list: 'all' }) => {
  const read = (await dispatcher.invoke('tasks.donePage', [cursor, limit, filter])) as {
    tasks: Task[]
    remaining: number
  }
  return { ids: read.tasks.map((task) => task.id), remaining: read.remaining, tasks: read.tasks }
}

it('pages a host’s done threads by when they were marked done and then by id, to the last one', async () => {
  // Several in each moment, so pages end in the middle of one.
  for (let index = 0; index < 60; index++) add(`t${index}`, 1000 - Math.floor(index / 7))
  add('open', null)
  add('archived', 2000, 'p', 'archived')
  const want = workspace
    .listTasks()
    .filter((task) => task.doneAt && task.status !== 'archived')
    .sort(doneOrder)
    .map((task) => task.id)
  const got: string[] = []
  let cursor: DoneCursor | null = null
  let remaining = 60
  while (remaining) {
    const read = await page(cursor, 25)
    got.push(...read.ids)
    const last = read.tasks.at(-1)!
    cursor = { doneAt: last.doneAt!, id: last.id }
    expect(read.remaining).toBe(remaining - read.ids.length)
    remaining = read.remaining
    // One reopens and another is removed between pages, both already read, and one more finishes.
    if (got.length === 25) {
      workspace.setDone('t0', false)
      db.prepare("DELETE FROM tasks WHERE id = 't1'").run()
      add('late', 5000)
    }
  }
  expect(got).toEqual(want)
  expect(await page(cursor, 0)).toMatchObject({ ids: [], remaining: 0 })
})

it('counts and pages one list: a chat’s own threads, the rest, a project or the words searched', async () => {
  add('chat', null, 'no-project')
  workspace.setAppState('channel-thread:chat', { id: 'ramu-chat', name: 'Ramu', inApp: true })
  add('own', 9)
  add('deeper', 8, 'q')
  link('chat', 'own')
  link('own', 'deeper')
  add('free', 7)
  add('other', 6, 'q')
  expect(await page(null, 10, { list: 'chat', chat: 'chat' })).toMatchObject({ ids: ['own', 'deeper'], remaining: 0 })
  expect(await page(null, 1, { list: 'threads' })).toMatchObject({ ids: ['free'], remaining: 1 })
  expect(await page(null, 0, { list: 'all', projects: ['q'] })).toMatchObject({ ids: [], remaining: 2 })
  expect(await page(null, 10, { list: 'all', query: 'thread other' })).toMatchObject({ ids: ['other'] })
  await expect(page(null, 51)).rejects.toThrow()
})

it('lets a person who may only look read them', () => {
  expect(viewerMayInvoke('tasks.donePage')).toBe(true)
})

it('says a thread was deleted only by its own record of it, whoever asks', async () => {
  const project = await workspace.createTask({ projectId: NO_PROJECT, title: 'One', mode: 'current' })
  add('kept', null)
  add('thread', null)
  const deleted = (id: string) => dispatcher.invoke('tasks.deleted', [id])
  expect(await deleted(project.id)).toBe(null)
  await workspace.deleteTask(project.id, false)
  await workspace.deleteTask('thread', false)
  expect(await deleted(project.id)).toEqual({ project: true })
  expect(await deleted('thread')).toEqual({ project: false })
  expect(await deleted('kept')).toBe(null)
  expect(await deleted('pending-1')).toBe(null)
  expect(viewerMayInvoke('tasks.deleted')).toBe(true)
})
