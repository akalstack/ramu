import { expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { StorageItem, StorageSnapshot } from '@ramu/shared/storage'
import type { StorageService } from '../src/background/storage'
import { registerStorageTools } from '../src/background/storageTools'

type Handler = (
  args: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{
  isError?: boolean
  content: { text: string }[]
}>

const items: StorageItem[] = [
  {
    id: 'mine',
    category: 'worktree',
    label: 'Mine',
    path: '/w/mine',
    bytes: 10,
    taskId: 'started',
    thread: 'archived',
    work: 'saved',
    removable: true,
    undo: 'on-remote',
  },
  {
    id: 'unpushed',
    category: 'worktree',
    label: 'Unpushed',
    path: '/w/unpushed',
    bytes: 20,
    taskId: 'started',
    thread: 'done',
    work: 'unpushed',
    removable: true,
    undo: 'kept-in-git',
  },
  {
    id: 'cache',
    category: 'build-cache',
    label: 'Cache',
    path: '/w/mine/node_modules',
    bytes: 5,
    taskId: 'thread',
    removable: true,
    undo: 'rebuilt',
  },
]

function setup(caller: Parameters<typeof registerStorageTools>[2]['caller'], answer: boolean, full = false) {
  const handlers = new Map<string, Handler>()
  const server = { registerTool: (name: string, _: unknown, handler: Handler) => handlers.set(name, handler) }
  const free = vi.fn(async (ids: readonly string[], confirmed: readonly string[] = []) => ({
    freedBytes: 0,
    removed: ids.map((id) => ({ id, label: id, bytes: 0, undo: 'none' as const })),
    skipped: [],
    confirmed,
  }))
  const storage = { item: (id: string) => items.find((item) => item.id === id) ?? null, free }
  const ask = vi.fn(async (_detail: string, _signal: AbortSignal) => answer)
  registerStorageTools(server as unknown as McpServer, storage as unknown as StorageService, {
    caller,
    ask,
    actsFreely: () => full,
  })
  const call = async (ids: string[]) =>
    handlers.get('storage_free')!({ ids, why: 'Disk is full' }, { signal: new AbortController().signal })
  return { call, free, ask }
}

const loose: StorageItem = {
  id: 'worktree:/w/menu',
  category: 'worktree',
  label: 'shop/menu',
  path: '/w/menu',
  bytes: 40,
  disk: 'd',
  thread: 'none',
  work: 'saved',
  branch: 'menu',
  merged: true,
  shares: true,
  removable: true,
  undo: 'on-remote',
}

const chat = () => ({ taskId: 'caller', related: new Set(['started']) })

it('frees safe items of the threads the caller started without asking', async () => {
  const { call, free, ask } = setup(chat, true)
  await call(['mine'])
  expect(ask).not.toHaveBeenCalled()
  expect(free).toHaveBeenCalledWith(['mine'], [])
})

it('asks the person before removing unpushed work, and confirms only that item', async () => {
  const { call, free, ask } = setup(chat, true)
  await call(['mine', 'unpushed'])
  expect(ask).toHaveBeenCalledOnce()
  expect(ask.mock.calls[0]![0]).toContain('not committed or pushed')
  expect(free).toHaveBeenCalledWith(['mine', 'unpushed'], ['unpushed'])
})

it('asks nothing in Full access, and leaves unsaved work and what Ramu protects', async () => {
  const { call, free, ask } = setup(() => ({ taskId: 'thread', related: new Set<string>() }), false, true)
  const result = await call(['cache', 'mine', 'unpushed'])
  expect(ask).not.toHaveBeenCalled()
  expect(free).toHaveBeenCalledWith(['cache', 'mine'], [])
  expect(result.content[0]!.text).toContain('not committed or pushed')
})

it('removes nothing when the person declines', async () => {
  const { call, free } = setup(chat, false)
  const result = await call(['mine', 'unpushed'])
  expect(result.isError).toBe(true)
  expect(free).not.toHaveBeenCalled()
})

it('lets a thread free its own caches at once and asks for another thread’s work', async () => {
  const { call, free, ask } = setup(() => ({ taskId: 'thread', related: new Set<string>() }), true)
  await call(['cache', 'mine'])
  expect(ask).toHaveBeenCalledOnce()
  expect(free).toHaveBeenCalledWith(['cache', 'mine'], [])
})

it('asks the person before it removes a worktree of no thread, and removes it once they agree', async () => {
  items.push(loose)
  try {
    const no = setup(chat, false)
    expect((await no.call([loose.id])).isError).toBe(true)
    expect(no.free).not.toHaveBeenCalled()
    const yes = setup(chat, true)
    await yes.call([loose.id])
    expect(yes.ask.mock.calls[0]![0]).toContain('belongs to no thread, branch menu, merged')
    expect(yes.free.mock.calls[0]!.slice(0, 2)).toEqual([[loose.id], [loose.id]])
  } finally {
    items.pop()
  }
})

it('reads every disk, and says of a worktree of no thread why it stays', async () => {
  const handlers = new Map<string, Handler>()
  const server = { registerTool: (name: string, _: unknown, handler: Handler) => handlers.set(name, handler) }
  const GB = 1024 ** 3
  const base = { critical: false, uses: ['repositories' as const], ramuBytes: 2 * GB, totals: { logs: 2 * GB } }
  const snapshot: StorageSnapshot = {
    disk: null,
    low: false,
    critical: false,
    ramuBytes: 0,
    totals: {},
    items: [{ ...loose, removable: false, blocked: { text: 'Used by {0}', values: { 0: 'Menu page' } } }],
    disks: [
      { ...base, id: 'd', name: 'Drive', low: true, space: { freeBytes: 9 * GB, totalBytes: 466 * GB } },
      { ...base, id: 'b', name: 'Backup', low: false, space: null },
    ],
    measuredAt: 1,
    measuring: false,
  }
  const storage = { snapshot: async () => snapshot, measure: async () => {} }
  registerStorageTools(server as unknown as McpServer, storage as unknown as StorageService, {
    caller: chat,
    ask: async () => false,
    actsFreely: () => false,
  })
  const answer = await handlers.get('storage_status')!({}, { signal: new AbortController().signal })
  const read = JSON.parse(answer.content[0]!.text) as { disks: object[]; items?: object[] }
  expect(read.disks).toMatchObject([
    { id: 'd', disk: 'Drive', free: '9.0 GB', total: '466 GB', low: true, ramu: '2.0 GB' },
    { id: 'b', disk: 'Backup', connected: false },
  ])
  expect(JSON.stringify(read)).toContain('"staysBecause":"Used by Menu page"')
})
