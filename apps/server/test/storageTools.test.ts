import { expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { StorageItem } from '@ramu/shared/storage'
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

function setup(caller: Parameters<typeof registerStorageTools>[2]['caller'], answer: boolean) {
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
  registerStorageTools(server as unknown as McpServer, storage as unknown as StorageService, { caller, ask })
  const call = async (ids: string[]) =>
    handlers.get('storage_free')!({ ids, why: 'Disk is full' }, { signal: new AbortController().signal })
  return { call, free, ask }
}

const chat = () => ({ kind: 'ramu-chat' as const, related: new Set(['started']) })

it('frees safe items of the chat’s own threads without asking', async () => {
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

it('removes nothing when the person declines', async () => {
  const { call, free } = setup(chat, false)
  const result = await call(['mine', 'unpushed'])
  expect(result.isError).toBe(true)
  expect(free).not.toHaveBeenCalled()
})

it('lets a project thread free only its own caches', async () => {
  const { call, free, ask } = setup(() => ({ kind: 'thread', taskId: 'thread' }), true)
  const result = await call(['cache', 'mine'])
  expect(ask).not.toHaveBeenCalled()
  expect(free).toHaveBeenCalledWith(['cache'], [])
  expect(JSON.parse(result.content[0]!.text).skipped.map((entry: { id: string }) => entry.id)).toEqual(['mine'])
})
