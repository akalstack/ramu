import { afterEach, expect, it, vi } from 'vitest'
import { testFolders } from './fixtures/artifactFolders'
import { openDb, type Db } from '../src/db'
import { InteractiveStore } from '../src/interactive/store'
import { PageStore } from '../src/interactive/pages'

const databases: Db[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})

function setup() {
  const db = openDb(':memory:')
  databases.push(db)
  const interactive = new InteractiveStore(db, testFolders(), vi.fn(), vi.fn())
  const insert = db.prepare(
    'INSERT INTO artifacts (id,kind,data,current_version,pinned,created_at,changed_at) VALUES (?,?,?,1,?,0,?)',
  )
  const add = (id: string, kind: string, title: string, changed: number, pinned = 0) =>
    insert.run(
      id,
      kind,
      JSON.stringify({ title, icon: '', projectId: null, sessionId: 's', capabilities: {}, grants: {} }),
      pinned,
      changed,
    )
  return { pages: new PageStore(db, interactive), add }
}

it('pages artifacts pinned first then newest, past the old list’s cap, without repeating or skipping one', () => {
  const { pages, add } = setup()
  for (let index = 0; index < 520; index++) add(`a${String(index).padStart(3, '0')}`, 'doc', `Note ${index}`, index % 7)
  add('pinned', 'doc', 'Pinned', 0, 1)
  const seen: string[] = []
  let cursor: string | null = null
  do {
    const page = pages.page({}, cursor, 100)
    seen.push(...page.items.map((item) => item.id))
    cursor = page.next
  } while (cursor)
  expect(seen).toHaveLength(521)
  expect(new Set(seen).size).toBe(521)
  expect(seen[0]).toBe('pinned')
  expect(pages.list()).toHaveLength(500)
})

it('finds artifacts by title and kind on the host and lists every kind for the filter', () => {
  const { pages, add } = setup()
  add('d1', 'doc', 'Launch plan', 3)
  add('d2', 'doc', 'Budget', 2)
  add('p1', 'page', 'Launch dashboard', 1)
  const launch = pages.page({ query: 'LAUNCH' }, null, 10)
  expect(launch.items.map((item) => item.id)).toEqual(['d1', 'p1'])
  expect(launch.next).toBeNull()
  expect(pages.page({ kind: 'doc' }, null, 10).items.map((item) => item.id)).toEqual(['d1', 'd2'])
  expect(pages.page({ kind: 'page' }, null, 10).items.map((item) => item.id)).toEqual(['p1'])
  expect(launch.kinds.sort()).toEqual(['doc', 'page'])
})
