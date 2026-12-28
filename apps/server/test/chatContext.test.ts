import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { checkRpcResult } from '@ramu/shared/rpcResults'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'
import { NO_PROJECT } from '@ramu/shared/types'
import { folderCtx } from '@ramu/shared/workspace/folderContext'
import { openDb, type Db } from '../src/db'
import { markInAppChat } from '../src/workspace/channelThreads'
import { ChatContextService, chatContextKey } from '../src/workspace/chatContext'
import { instructionsBlock, noteInstructions, saveChatInstructions } from '../src/workspace/chatInstructions'
import { Workspace } from '../src/workspace/workspace'

let db: Db
let ws: Workspace
let chatId: string
let dir: string
const inspect = async (path: string) => realpathSync(path)

beforeEach(async () => {
  db = openDb(':memory:')
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-context-')))
  ws = new Workspace(db, join(dir, 'worktrees'))
  mkdirSync(join(dir, 'app'))
  mkdirSync(join(dir, 'notes'))
  db.prepare('INSERT INTO projects (id, name, root, created_at) VALUES (?, ?, ?, ?)').run(
    'p1',
    'app',
    join(dir, 'app'),
    1,
  )
  chatId = (await ws.createTask({ projectId: NO_PROJECT, title: 'Chat', mode: 'current' })).id
  markInAppChat(db, chatId, 'Chat')
})

it('keeps the repositories and folders of a project, once each, and tells its agent', async () => {
  const changed = vi.fn()
  const service = new ChatContextService(db, changed)
  expect(ws.getTask(chatId).contextItems).toBe(0)
  expect(ws.getTask(chatId).context).toEqual({ items: [], removed: [] })
  expect(instructionsBlock(db, chatId)).toBeUndefined()
  const entries = await service.set(
    chatId,
    [
      { kind: 'repository', id: 'p1' },
      // The folder of a repository Ramu knows is that repository.
      { kind: 'folder', path: join(dir, 'app') },
      { kind: 'folder', path: join(dir, 'notes') },
    ],
    inspect,
  )
  expect(entries).toEqual([
    { kind: 'repository', id: 'p1', name: 'app', path: join(dir, 'app') },
    { kind: 'folder', path: join(dir, 'notes'), name: 'notes' },
  ])
  expect(ws.getTask(chatId).contextItems).toBe(2)
  expect(changed).toHaveBeenCalledOnce()
  // What an app checks before it accepts the answer.
  expect(() => checkRpcResult(RPC_RESULTS, 'tasks.list', ws.listTasks())).not.toThrow()
  expect(() => checkRpcResult(RPC_RESULTS, 'chats.context', service.view(chatId))).not.toThrow()
  saveChatInstructions(db, chatId, 'Be brief.', 'person')
  const told = instructionsBlock(db, chatId)!
  expect(told).toContain('Be brief.')
  expect(told).toContain(`- repository "app" at ${JSON.stringify(join(dir, 'app'))}`)
  expect(told).toContain('- folder "notes"')
})

it('reaches a resumed session once after it changes, and goes with the project', async () => {
  const service = new ChatContextService(db)
  expect(noteInstructions(db, chatId, true)).toBe('')
  await service.set(chatId, [{ kind: 'folder', path: join(dir, 'notes') }], inspect)
  expect(noteInstructions(db, chatId, true)).toContain('notes')
  expect(noteInstructions(db, chatId, true)).toBe('')
  await ws.deleteTask(chatId, false)
  expect(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(chatContextKey(chatId))).toBeUndefined()
})

it('refuses what is not there, and keeps a folder whose drive is away', async () => {
  const service = new ChatContextService(db)
  await expect(service.set(chatId, [{ kind: 'repository', id: 'gone' }], inspect)).rejects.toThrow(/no longer/)
  await expect(service.set(chatId, [{ kind: 'folder', path: join(dir, 'gone') }], inspect)).rejects.toThrow()
  const notes = { kind: 'folder', path: join(dir, 'notes') } as const
  await service.set(chatId, [notes], inspect)
  const away = async () => Promise.reject(new Error('not mounted'))
  expect(await service.set(chatId, [notes, { kind: 'repository', id: 'p1' }], away)).toHaveLength(2)
  // A repository taken out of Ramu leaves the list.
  db.prepare('DELETE FROM projects WHERE id = ?').run('p1')
  expect(service.view(chatId)).toHaveLength(1)
  const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Scratch', mode: 'current' })
  expect(ws.getTask(thread.id).contextItems).toBeUndefined()
  expect(ws.getTask(thread.id).context).toBeUndefined()
  await expect(service.set(thread.id, [notes], inspect)).rejects.toThrow(/Only a project/)
})

it('opens a plain folder of Context for files and terminals, only while Context holds it', async () => {
  const service = new ChatContextService(db)
  const path = join(dir, 'notes')
  const ctx = folderCtx(chatId, path)
  expect(ctx.length).toBeLessThanOrEqual(100)
  expect(() => ws.fileBindings(ctx)).toThrow(/no longer/)
  await service.set(
    chatId,
    [
      { kind: 'folder', path },
      { kind: 'repository', id: 'p1' },
    ],
    inspect,
  )
  expect(ws.getTask(chatId).context).toEqual({
    items: [
      { kind: 'folder', path, ctx },
      { kind: 'repository', id: 'p1' },
    ],
    removed: [],
  })
  expect(ws.fileBindings(ctx)).toMatchObject([{ cwd: path, repoName: 'notes', folderOnly: true }])
  expect(ws.explorerBindings(ctx)).toHaveLength(1)
  expect(ws.terminalFolder(ctx)).toBe(path)
  ws.setTaskUi(ctx, { views: [], activeViewId: 'x' })
  expect(ws.getTaskUi(ctx).activeViewId).toBe('x')
  // Another project's context opens nothing of this one's, and a folder that is gone is not made again.
  expect(() => ws.fileBindings(folderCtx('other', path))).toThrow(/no longer/)
  rmdirSync(path)
  expect(ws.explorerBindings(ctx)).toEqual([])
  expect(() => ws.terminalFolder(ctx)).toThrow(/not there any more/)
  expect(existsSync(path)).toBe(false)
  await service.set(chatId, [], inspect)
  expect(ws.getTask(chatId).context).toEqual({ items: [], removed: ['p1'] })
  expect(() => ws.fileBindings(ctx)).toThrow(/no longer/)
})
