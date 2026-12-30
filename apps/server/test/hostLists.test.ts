import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { HostLists } from '@ramu/shared/hostOverview'
import { isReadMethod } from '@ramu/shared/readMethods'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { createDispatcher, type Services } from '../src/ipc'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

// The sessions here carry only the fields the test reads, so their full shape is not checked.
beforeAll(() => {
  vi.stubEnv('RAMU_RESULT_CHECKS', '0')
})
afterAll(() => {
  vi.unstubAllEnvs()
})

let db: Db
let dispatcher: ReturnType<typeof createDispatcher>
let sessions: { id: string; taskId: string; parentId: string | null; state: string; snapshotAt: number }[]

beforeEach(() => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  sessions = []
  const agents = {
    all: () => sessions,
    helperSummaries: () => new Map(),
    listByTask: () => new Map(),
    providerUses: () => new Map(),
  }
  dispatcher = createDispatcher({ userData: '/tmp/ramu-host-lists', native: async () => null, send() {} }, {
    workspace: new Workspace(db, '/tmp/ramu-host-lists'),
    agents,
  } as unknown as Services)
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'Thread', 'current', 'idle', 1)",
  ).run()
})
afterEach(() => {
  dispatcher.close()
  db.close()
})

const session = (id: string, state = 'idle', parentId: string | null = null) => ({
  id,
  taskId: 't',
  parentId,
  state,
  snapshotAt: 1,
})
const read = async (known?: string) =>
  (await dispatcher.invoke('tasks.overview', known === undefined ? [] : [known])) as HostLists

it('gives a host’s lists once, and again only after something in them changed', async () => {
  sessions = [session('s')]
  const first = await read()
  expect(first.lists?.tasks.map(({ id }) => id)).toEqual(['t'])
  expect(first.lists?.agents.map(({ id }) => id)).toEqual(['s'])

  // The moment it was read is not a change.
  sessions = [{ ...session('s'), snapshotAt: 2 }]
  expect(await read(first.key)).toEqual({ key: first.key })

  await dispatcher.invoke('tasks.rename', ['t', 'Another title'])
  const renamed = await read(first.key)
  expect(renamed.key).not.toBe(first.key)
  expect(renamed.lists?.tasks[0]?.title).toBe('Another title')

  sessions = [session('s', 'running')]
  expect((await read(renamed.key)).lists?.agents[0]?.state).toBe('running')
})

it('leaves out helpers that are done, which nothing in the list of hosts shows', async () => {
  sessions = [session('s'), session('done', 'idle', 's'), session('busy', 'running', 's')]
  expect((await read()).lists?.agents.map(({ id }) => id)).toEqual(['s', 'busy'])
})

it('is a read a view-only device may make', () => {
  expect(isReadMethod('tasks.overview')).toBe(true)
  expect(viewerMayInvoke('tasks.overview')).toBe(true)
})
